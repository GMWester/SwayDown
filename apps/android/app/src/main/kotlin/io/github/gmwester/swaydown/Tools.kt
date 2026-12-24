package io.github.gmwester.swaydown

import android.system.Os
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream
import kotlin.concurrent.thread

/** How a program ended. */
class Finished(
    /** Null when it was stopped or never started. */
    val code: Int?,
    val out: String,
    val err: String,
    val stopped: Boolean,
)

/** A program that is running. */
interface Running {
    /** Ends it and everything it started, as Ctrl+C does. What it has saved so far stays. */
    fun stop()
}

/**
 * The programs that came with the app: Python with the downloader, the JavaScript engine the downloader asks
 * for, and the small ffmpeg that writes the finished files.
 */
class Tools(private val app: SwayDown) {
    /** Where Android has put the app's libraries. It runs programs from nowhere else. */
    private val libraries get() = File(app.applicationInfo.nativeLibraryDir)

    /** What came along beside them, unpacked. Another place for every version of the app. */
    private val home by lazy {
        val installed = app.packageManager.getPackageInfo(app.packageName, 0).lastUpdateTime
        File(app.filesDir, "programs/$installed")
    }

    /** The downloader that came with the app. It is there once something has been run. */
    val downloader get() = File(home, "downloader/__main__.py")
    val version: String by lazy { JSONObject(app.assets.open("programs/versions.json").reader().use { it.readText() }).getString("downloader") }
    private val certificates get() = File(home, "certificates.pem")

    /** Runs a version of the downloader. */
    fun downloader(program: String, words: List<String>, folder: File?, onLine: ((String) -> Unit)?, onEnd: (Finished) -> Unit): Running {
        prepare()
        val helpers = listOf("--js-runtimes", "quickjs:${File(libraries, "libqjs.so")}", "--ffmpeg-location", File(libraries, "libffmpeg.so").path)
        return start(listOf(File(libraries, "libpython-run.so").path, program) + helpers + words, folder, onLine, onEnd)
    }

    fun media(words: List<String>, onEnd: (Finished) -> Unit): Running =
        start(listOf(File(libraries, "libffmpeg.so").path) + words, null, null, onEnd)

    /** Starts the downloader and all it needs, and says what they call themselves. */
    fun about(then: (String) -> Unit) {
        val began = System.nanoTime()
        thread {
            // Without an address it only introduces itself.
            downloader(downloader.path, listOf("--ignore-config", "--verbose"), null, null) { end ->
                fun said(pattern: String) = Regex(pattern).find(end.err)?.groupValues?.get(1)
                val parts = listOf(said("yt-dlp version \\S+?@(\\S+)")?.let { "yt-dlp $it" }, said("(Python [\\d.]+)"), said("exe versions: (ffmpeg [\\w.]+)"), said("JS runtimes: (\\S+)"))
                val took = (System.nanoTime() - began) / 1_000_000_000.0
                then(if (null in parts) "Downloads cannot work here: $parts ${end.err.takeLast(500)}" else "%s (%.1f s)".format(Locale.ROOT, parts.joinToString(", "), took))
            }
        }
    }

    /** Unpacks what is needed, once for every version of the app. */
    @Synchronized
    private fun prepare() {
        val own = File(home, "lib/python3.14/lib-dynload")
        if (!home.exists()) {
            val next = File("$home.new")
            next.deleteRecursively()
            app.assets.open("programs/python.zip").use { unpack(it, File(next, "lib/python3.14")) }
            app.assets.open("programs/yt-dlp").use { unpack(it, File(next, "downloader")) }
            app.assets.open("programs/certificates.pem").use { from -> File(next, "certificates.pem").outputStream().use(from::copyTo) }
            if (!next.renameTo(home)) throw IOException("$next could not be put in its place")
        }
        // Python looks for its parts under their own names. Where they really are changes whenever Android
        // moves the app.
        for (part in libraries.listFiles().orEmpty()) {
            val name = Regex("libpy\\.(\\w+)\\.so").matchEntire(part.name)?.groupValues?.get(1) ?: continue
            val link = File(own, "$name.so")
            if (runCatching { Os.readlink(link.path) }.getOrNull() == part.path) continue
            own.mkdirs()
            link.delete()
            Os.symlink(part.path, link.path)
        }
    }

    /** Removes what older versions of the app have left. */
    @Synchronized
    fun tidy() {
        for (old in File(app.filesDir, "programs").listFiles().orEmpty()) if (old != home) old.deleteRecursively()
    }

    private fun start(command: List<String>, folder: File?, onLine: ((String) -> Unit)?, onEnd: (Finished) -> Unit): Running {
        val program = try {
            ProcessBuilder(command).directory(folder ?: app.cacheDir).apply {
                environment().putAll(
                    mapOf(
                        "HOME" to app.filesDir.path,
                        "TMPDIR" to app.cacheDir.path,
                        "LD_LIBRARY_PATH" to libraries.path,
                        "PYTHONHOME" to home.path,
                        "PYTHONUTF8" to "1",
                        "SSL_CERT_FILE" to certificates.path,
                    ),
                )
            }.start()
        } catch (problem: IOException) {
            onEnd(Finished(null, "", problem.message.orEmpty(), false))
            return object : Running {
                override fun stop() {}
            }
        }
        val stopped = AtomicBoolean()
        thread(name = "SwayDown program") {
            var err = ""
            val complaints = thread(name = "SwayDown program's complaints") {
                err = program.errorStream.reader().use { it.readText() }.takeLast(COMPLAINT_LIMIT)
            }
            val out = program.inputStream.bufferedReader().use { said ->
                if (onLine == null) said.readText() else "".also { said.forEachLine(onLine) }
            }
            complaints.join()
            val code = program.waitFor()
            onEnd(Finished(if (stopped.get()) null else code, out, err, stopped.get()))
        }
        return object : Running {
            override fun stop() {
                stopped.set(true)
                // Python's starter takes this for the sign to stop. The other programs end at once.
                runCatching { program.outputStream.close() }
                if (command[0].endsWith("ffmpeg.so")) program.destroy()
            }
        }
    }

    private companion object {
        const val COMPLAINT_LIMIT = 64_000
    }
}

/** Unpacks a zip file. The downloader's has a line before it, which other systems need for starting it. */
fun unpack(archive: InputStream, folder: File) {
    val root = folder.canonicalFile
    val from = archive.buffered()
    from.mark(LONGEST_LINE)
    if (from.read() == '#'.code) while (from.read() !in setOf('\n'.code, -1)) Unit else from.reset()
    ZipInputStream(from).use { zip ->
        for (entry in generateSequence(zip::getNextEntry)) {
            val file = File(root, entry.name).canonicalFile
            if (!file.path.startsWith("$root/")) throw IOException("The archive reaches outside its folder: ${entry.name}")
            if (entry.isDirectory) continue
            file.parentFile!!.mkdirs()
            file.outputStream().use(zip::copyTo)
        }
    }
}

private const val LONGEST_LINE = 256
