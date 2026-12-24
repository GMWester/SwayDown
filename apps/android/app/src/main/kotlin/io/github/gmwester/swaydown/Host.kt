package io.github.gmwester.swaydown

import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.GeckoWebExecutor
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebRequest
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
    private val running = ConcurrentHashMap<Int, Running>()
    private val shelf by lazy { Shelf(app) }

    /** The app's own files for downloads. Nothing outside of it is touched from there. */
    private val home = File(app.filesDir, "downloads")

    override fun onConnect(port: WebExtension.Port) = port.setDelegate(this)

    override fun onDisconnect(port: WebExtension.Port) {
        // Nobody would hear how they end.
        running.values.forEach { it.stop() }
    }

    override fun onPortMessage(message: Any, port: WebExtension.Port) {
        val question = message as? JSONObject ?: return
        val id = question.getInt("id")
        fun answer(what: String, value: Any?) = main.post { port.postMessage(JSONObject().put("id", id).put(what, value ?: JSONObject.NULL)) }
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
                        running[id] = if (what == "media") app.tools.media(words, end) else app.tools.downloader(question.getString("program"), words, folder, lines, end)
                    }
                    else -> answer("value", tell(what, question))
                }
            } catch (problem: Exception) {
                answer("error", problem.toString())
            }
        }
    }

    private fun tell(what: String, question: JSONObject): Any? {
        fun word(name: String): String = question.getString(name)
        fun file(name: String = "path") = own(word(name))
        return when (what) {
            "about" -> JSONObject().put("home", home.path).put("usualFolder", Shelf.USUAL)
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
            else -> throw IllegalArgumentException("Nobody knows what \"$what\" means")
        }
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

    private companion object {
        const val TIMEOUT = 120_000L
    }
}
