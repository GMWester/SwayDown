package io.github.gmwester.swaydown

import java.io.File
import java.io.IOException
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/** Notes what happened, to find out later why something did not work. Never what was watched. */
class Diary(private val file: File, private val now: () -> LocalDateTime = LocalDateTime::now) {
    private val lines = ArrayDeque<String>()
    private var added = 0

    init {
        try {
            if (file.exists()) lines += file.readLines().takeLast(LENGTH)
        } catch (_: IOException) {
            // A new one then.
        }
    }

    @Synchronized
    fun note(what: String) {
        val line = "${now().format(TIME)}  ${what.replace(ADDRESS, "(address)").replace(Regex("\\s+"), " ").trim()}"
        lines += line
        try {
            if (lines.size > LENGTH) lines.removeFirst()
            // Adding a line is cheap. The file is only written anew when it has grown to double its length.
            if (++added < LENGTH) {
                file.appendText("$line\n")
            } else {
                added = 0
                file.writeText(text() + "\n")
            }
        } catch (_: IOException) {
            // No room or no right to write. It is still in memory.
        }
    }

    @Synchronized
    fun text(): String = lines.joinToString("\n")

    private companion object {
        const val LENGTH = 1000
        val ADDRESS = Regex("https?://\\S+")
        val TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
    }
}
