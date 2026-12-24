package io.github.gmwester.swaydown

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.widget.Toast
import androidx.core.net.toUri
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.GeckoWebExecutor
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebRequest
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Does what SwayDown's downloads cannot do themselves, which run in the extension's background: files,
 * programs, and the person's folder. Every question has a number, and its answer has the same.
 */
class Host(private val app: SwayDown) : WebExtension.MessageDelegate, WebExtension.PortDelegate {
    private val main = Handler(Looper.getMainLooper())
    private val workers = Executors.newCachedThreadPool()
    private val running = ConcurrentHashMap<Int, Order>()
    private val shelf by lazy { Shelf(app) }

    /** The app's own files for downloads. Nothing outside of it is touched from there. */
    private val home = File(app.filesDir, "downloads")

    override fun onConnect(port: WebExtension.Port) = port.setDelegate(this)

    override fun onDisconnect(port: WebExtension.Port) {
        // Nobody would hear how they end.
        running.values.forEach { it.stop() }
        if (DownloadService.busy) bringBack(1)
    }

    /**
     * Android ends the extensions now and then to save memory. The engine starts them again when somebody looks
     * at the app, or when a page asks them something. Neither happens to a download that goes on in the background.
     */
    private fun bringBack(turn: Int) {
        // Longer each time, because a slow phone needs a while to start them.
        main.postDelayed({
            when {
                app.engine.hasExtension -> {}
                turn <= TURNS -> {
                    app.downloads.wake()
                    bringBack(turn + 1)
                }
                else -> {
                    app.diary.note("The downloads wait until SwayDown is opened")
                    DownloadService.tell(app, Busy(0, "", 0, 0, 0))
                }
            }
        }, turn * A_MOMENT)
    }

    override fun onPortMessage(message: Any, port: WebExtension.Port) {
        val question = message as? JSONObject ?: return
        val id = question.getInt("id")
        fun answer(what: String, value: Any?) = main.post { port.postMessage(JSONObject().put("id", id).put(what, value ?: JSONObject.NULL)) }
        // Known at once, so that it can be stopped before it has begun.
        val order = if (question.getString("what") in PROGRAMS) Order().also { running[id] = it } else null
        workers.execute {
            try {
                when (val what = question.getString("what")) {
                    "stop" -> running[question.getInt("which")]?.stop()
                    "downloader", "media" -> {
                        val words = question.getJSONArray("words").let { all -> List(all.length(), all::getString) }
                        val folder = question.optString("folder").ifEmpty { null }?.let(::own)
                        val lines: ((String) -> Unit)? = if (question.optBoolean("lines")) { line -> answer("line", line) } else null
                        val end = { end: Finished ->
                            running.remove(id)
                            answer("value", JSONObject().put("code", end.code ?: JSONObject.NULL).put("out", end.out).put("err", end.err).put("stopped", end.stopped))
                            Unit
                        }
                        order!!.begin(if (what == "media") app.tools.media(words, end) else app.tools.downloader(question.getString("program"), words, folder, lines, end))
                    }
                    "busy" -> main.post {
                        DownloadService.tell(app, Busy(question.getInt("active"), question.getString("title"), question.getLong("done"), question.getLong("total"), question.getInt("saved")))
                        if (question.getInt("active") > 0) app.downloads.window?.mayTell()
                        answer("value", null)
                    }
                    "saved" -> main.post {
                        app.saved.tell(question.getJSONArray("list"))
                        answer("value", null)
                    }
                    "watch" -> main.post {
                        app.saved.find(question.getString("which"))?.let {
                            app.downloads.show(false)
                            app.pages.openSaved(it)
                        }
                        answer("value", null)
                    }
                    "mayWrite" -> main.post { mayWrite(question.getString("folder")) { answer("value", null) } }
                    "pickFolder" -> main.post { pickFolder { answer("value", it) } }
                    "openElsewhere" -> main.post {
                        openElsewhere(question.getString("path"))
                        answer("value", null)
                    }
                    else -> answer("value", tell(what, question))
                }
            } catch (problem: Exception) {
                running.remove(id)
                // Without its words, which may name a video.
                app.diary.note("${question.optString("what")} did not work: ${problem.javaClass.simpleName}")
                answer("error", problem.toString())
            }
        }
    }

    /** A program that was asked for, whether it runs already or not. */
    private class Order : Running {
        private var program: Running? = null
        private var stopped = false

        @Synchronized
        fun begin(new: Running) {
            program = new
            if (stopped) new.stop()
        }

        @Synchronized
        override fun stop() {
            stopped = true
            program?.stop()
        }
    }

    private fun tell(what: String, question: JSONObject): Any? {
        fun word(name: String): String = question.getString(name)
        fun file(name: String = "path") = own(word(name))
        return when (what) {
            "about" -> app.tools.tidy().let { JSONObject() }.put("home", home.path).put("usualFolder", Shelf.USUAL).put("playsAv1", playsAv1())
                .put("downloader", JSONObject().put("path", app.tools.downloader.path).put("version", app.tools.version))
            "read" -> file().takeIf { it.isFile }?.readText()
            "save" -> save(file(), word("text"))
            "names" -> JSONArray(file().list().orEmpty().toList())
            "makeFolder" -> if (!file().isDirectory && !file().mkdirs()) throw IOException("${file()} could not be made") else null
            "remove" -> file().deleteRecursively()
            "move" -> if (!file("from").renameTo(file("to"))) throw IOException("${file("from")} could not be moved") else null
            "size" -> file().listFiles().orEmpty().sumOf { it.length() }
            "sha256" -> sha256(file())
            "unpack" -> file().inputStream().use { unpack(it, file("folder")) }.let { null }
            "fetch" -> fetch(word("address"), file())
            "reserve" -> shelf.reserve(word("folder"), question.optString("subfolder").ifEmpty { null }, word("name"))
            "finish" -> shelf.finish(word("unfinished")).let { (file, bytes) -> JSONObject().put("file", file).put("bytes", bytes) }
            "release" -> shelf.release(word("unfinished")).let { null }
            "tooSmall" -> shelf.tooSmall(word("unfinished"), question.getLong("bytes"), question.getLong("parts"))
            "exists" -> shelf.has(word("path"))
            "nameOf" -> shelf.nameOf(word("folder"))
            "picture" -> picture(file())
            else -> throw IllegalArgumentException("Nobody knows what \"$what\" means")
        }
    }

    /** Whether the phone has a part of its own for AV1. Doing without costs the battery, and Android 8 and 9 cannot. */
    private fun playsAv1() = Build.VERSION.SDK_INT >= 29 && MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { one ->
        !one.isEncoder && one.isHardwareAccelerated && MediaFormat.MIMETYPE_VIDEO_AV1 in one.supportedTypes
    }

    /** Before Android 10 the person has to allow it once. Whatever they say, [Shelf] finds out. */
    private fun mayWrite(folder: String, then: () -> Unit) {
        val window = app.downloads.window
        val settled = folder != Shelf.USUAL || Build.VERSION.SDK_INT >= 29 || app.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        if (settled || window == null) then() else window.mayWrite(then)
    }

    /** A path of the app's own. */
    private fun own(path: String): File {
        val file = File(path).canonicalFile
        if (!file.path.startsWith("${app.filesDir.canonicalPath}/")) throw IOException("EACCES: $path is not SwayDown's own")
        return file
    }

    /** Whole or not at all: neither a crash nor a full disk leaves half of it. */
    private fun save(file: File, text: String): Any? {
        val next = File("$file.next")
        next.writeText(text)
        if (!next.renameTo(file)) throw IOException("$file could not be saved")
        return null
    }

    private fun sha256(file: File): String {
        val sum = MessageDigest.getInstance("SHA-256")
        DigestInputStream(file.inputStream(), sum).use { from -> ByteArray(1 shl 16).let { while (from.read(it) >= 0) Unit } }
        return sum.digest().joinToString("") { "%02x".format(it) }
    }

    /** By the engine's own ways, but with nothing about any account. */
    private fun fetch(address: String, file: File): Any? {
        val answer = GeckoWebExecutor(app.engine.runtime).fetch(WebRequest(address), GeckoWebExecutor.FETCH_FLAGS_ANONYMOUS).poll(TIMEOUT) ?: throw IOException("$address did not answer")
        val body = answer.body
        if (answer.statusCode !in 200..299 || body == null) throw IOException("$address answered ${answer.statusCode}")
        body.use { from -> file.outputStream().use(from::copyTo) }
        return null
    }

    /** Small enough for a list, as an address that holds all of it. */
    private fun picture(file: File): String? {
        val bytes = ByteArrayOutputStream()
        smallPicture(file.path, WIDE)?.compress(Bitmap.CompressFormat.JPEG, 85, bytes) ?: return null
        return "data:image/jpeg;base64,${Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)}"
    }

    private fun pickFolder(then: (String?) -> Unit) {
        val window = app.downloads.window ?: return then(null)
        window.pickFolder { folder ->
            if (folder != null) shelf.keep(folder)
            then(folder?.toString())
        }
    }

    private fun openElsewhere(file: String) {
        val activity = app.downloads.window?.activity ?: return
        val open = Intent(Intent.ACTION_VIEW).setDataAndType(file.toUri(), "video/x-matroska").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            activity.startActivity(open)
        } catch (_: RuntimeException) {
            // Nothing for it there, or Android does not let it be handed over.
            Toast.makeText(activity, R.string.no_player, Toast.LENGTH_LONG).show()
        }
    }

    private companion object {
        val PROGRAMS = setOf("downloader", "media")
        const val TIMEOUT = 120_000L
        const val TURNS = 5
        const val A_MOMENT = 3_000L

        /** In dots, about twice what the list shows. */
        const val WIDE = 320
    }
}
