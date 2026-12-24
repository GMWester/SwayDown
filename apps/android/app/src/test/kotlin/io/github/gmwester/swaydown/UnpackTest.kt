package io.github.gmwester.swaydown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class UnpackTest {
    @get:Rule
    val folder = TemporaryFolder()

    private fun zip(vararg files: Pair<String, String>, before: String = ""): ByteArray {
        val bytes = ByteArrayOutputStream()
        bytes.write(before.toByteArray())
        ZipOutputStream(bytes).use { zip ->
            for ((name, text) in files) {
                zip.putNextEntry(ZipEntry(name))
                zip.write(text.toByteArray())
            }
        }
        return bytes.toByteArray()
    }

    @Test
    fun `unpacks a zip with all its folders`() {
        val to = File(folder.root, "to")
        unpack(zip("a.txt" to "one", "deep/er/b.txt" to "two").inputStream(), to)
        assertEquals("one", File(to, "a.txt").readText())
        assertEquals("two", File(to, "deep/er/b.txt").readText())
    }

    @Test
    fun `reads past the line that other systems start the downloader with`() {
        val to = File(folder.root, "to")
        unpack(zip("__main__.py" to "import yt_dlp", before = "#!/usr/bin/env python3\n").inputStream(), to)
        assertEquals("import yt_dlp", File(to, "__main__.py").readText())
    }

    @Test
    fun `writes nothing outside its folder`() {
        val to = File(folder.root, "to")
        assertThrows(IOException::class.java) { unpack(zip("../out.txt" to "no").inputStream(), to) }
        assertFalse(File(folder.root, "out.txt").exists())
    }
}
