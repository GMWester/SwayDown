package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.LocalDateTime

class DiaryTest {
    @get:Rule
    val folder = TemporaryFolder()
    private val file by lazy { folder.root.resolve("diary.txt") }
    private fun diary() = Diary(file) { LocalDateTime.of(2026, 12, 23, 14, 3, 10) }

    @Test
    fun `a note has its time, and is still there after a restart`() {
        diary().note("Playing")
        val later = diary()
        later.note("Paused")
        assertEquals("2026-12-23 14:03:10  Playing\n2026-12-23 14:03:10  Paused", later.text())
        assertEquals(later.text(), diary().text())
    }

    @Test
    fun `it keeps the newest thousand, also on the disk`() {
        val diary = diary()
        repeat(2500) { diary.note("Note $it") }
        for (text in listOf(diary.text(), diary().text())) {
            val lines = text.lines()
            assertEquals(1000, lines.size)
            assertTrue(lines.first().endsWith("Note 1500"))
            assertTrue(lines.last().endsWith("Note 2499"))
        }
        assertTrue(file.readLines().size < 2000)
    }

    @Test
    fun `a line break does not make two notes`() {
        val diary = diary()
        diary.note("First\nsecond\r\n third")
        assertEquals("2026-12-23 14:03:10  First second third", diary.text())
    }

    @Test
    fun `an address never gets in, whoever wrote it into a message`() {
        val diary = diary()
        diary.note("SwayDown crashed: no such page: https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=1, at YouTubePage.kt")
        assertEquals("2026-12-23 14:03:10  SwayDown crashed: no such page: (address) at YouTubePage.kt", diary.text())
    }

    @Test
    fun `without a place to write it still notes`() {
        val diary = Diary(folder.root) { LocalDateTime.of(2026, 12, 23, 14, 3, 10) }
        diary.note("Playing")
        assertEquals("2026-12-23 14:03:10  Playing", diary.text())
    }
}
