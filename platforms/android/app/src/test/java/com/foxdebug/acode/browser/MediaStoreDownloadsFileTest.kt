package com.foxdebug.acode.browser

import android.content.Context
import android.provider.MediaStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [29])
class MediaStoreDownloadsFileTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private lateinit var provider: FakeMediaProvider

    @Before
    fun setUp() {
        provider = Robolectric.setupContentProvider(FakeMediaProvider::class.java, MediaStore.AUTHORITY)
    }

    @Test
    fun publishesThePendingEntryOnSave() {
        val file = open("table.csv")
        file.write("a,b".toByteArray())
        assertTrue(provider.entries.values.single().isPending)

        file.save()

        val entry = provider.entries.values.single()
        assertFalse(entry.isPending)
        assertEquals("table.csv", entry.name)
        assertEquals("a,b", entry.file.readText())
    }

    @Test
    fun createsASeparateEntryForADuplicateName() {
        for (content in listOf("first", "second")) {
            open("report.txt").apply {
                write(content.toByteArray())
                save()
            }
        }

        assertEquals(
            listOf("first", "second"),
            provider.entries.values.map { it.file.readText() },
        )
    }

    @Test
    fun discardRemovesThePendingEntry() {
        open("partial.txt").apply {
            write("partial".toByteArray())
            discard()
        }

        assertTrue(provider.entries.isEmpty())
    }

    @Test
    fun discardAfterSaveKeepsTheEntry() {
        open("saved.txt").apply {
            save()
            discard()
        }

        assertEquals("saved.txt", provider.entries.values.single().name)
    }

    @Test
    fun saveAfterDiscardFails() {
        val file = open("cancelled.txt")
        file.discard()

        assertThrows(IOException::class.java) { file.save() }
        assertTrue(provider.entries.isEmpty())
    }

    @Test
    fun removesTheEntryWhenItCannotBeOpened() {
        provider.failsToOpen = true

        assertThrows(IOException::class.java) { open("broken.txt") }
        assertTrue(provider.entries.isEmpty())
    }

    @Test
    fun discardRemovesTheEntryWhenPublishingFails() {
        val file = open("unpublished.txt")
        provider.failsToUpdate = true

        assertThrows(IOException::class.java) { file.save() }
        file.discard()

        assertTrue(provider.entries.isEmpty())
    }

    private fun open(name: String) = DownloadsFile(context, name, null).apply { open() }
}
