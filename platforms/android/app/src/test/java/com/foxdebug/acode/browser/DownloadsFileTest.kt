package com.foxdebug.acode.browser

import android.content.Context
import android.os.Environment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
class DownloadsFileTest {
    private val context: Context = RuntimeEnvironment.getApplication()

    @Test
    fun keepsTheRequestedNameInsideDownloads() {
        assertEquals("notes.foo", resolve("notes.foo"))
        assertEquals("_.._evil.txt", resolve("../../evil.txt"))
        assertEquals("a_b.txt", resolve("a\\b.txt"))
        assertEquals("gitignore", resolve(".gitignore"))
        assertTrue(resolve("..").isNotEmpty())
        assertTrue(resolve("").isNotEmpty())
    }

    @Test
    fun neverOverwritesAnExistingFile() {
        save("report.txt", "first")
        save("report.txt", "second")
        save("README", "third")
        save("README", "fourth")

        assertEquals("first", inDownloads("report.txt").readText())
        assertEquals("second", inDownloads("report (1).txt").readText())
        assertEquals("fourth", inDownloads("README (1)").readText())
    }

    @Test
    fun discardRemovesThePartialFile() {
        val file = DownloadsFile(context, "partial.txt", null)
        file.open()
        file.write("partial".toByteArray())
        file.discard()

        assertFalse(file.isOpen)
        assertFalse(inDownloads("partial.txt").exists())
    }

    @Test
    fun discardAfterSaveKeepsTheFile() {
        save("saved.txt", "saved").discard()

        assertEquals("saved", inDownloads("saved.txt").readText())
    }

    @Test
    fun rejectsWritesBeforeTheUserConfirms() {
        val file = DownloadsFile(context, "early.txt", null)

        assertThrows(IOException::class.java) { file.write(ByteArray(1)) }
        assertFalse(inDownloads("early.txt").exists())
    }

    private fun resolve(name: String) = DownloadsFile.resolveName(name, "text/plain")

    private fun save(
        name: String,
        content: String,
    ) = DownloadsFile(context, name, "text/plain").apply {
        open()
        write(content.toByteArray())
        save()
    }

    @Suppress("DEPRECATION")
    private fun inDownloads(name: String) =
        File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            name,
        )
}
