package com.foxdebug.acode.file

import android.content.ContextWrapper
import android.os.Environment
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowEnvironment
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28, 29])
class InternalStorageTest {
    @get:Rule
    val storage = TemporaryFolder()

    private val appDirectories = mutableListOf<File>()

    private val context =
        object : ContextWrapper(RuntimeEnvironment.getApplication()) {
            override fun getExternalFilesDirs(type: String?) = appDirectories.toTypedArray()
        }

    @Test
    fun usesThePrimaryVolumeWhenItIsBuiltIn() {
        val builtIn = addVolume("emulated", removable = false)
        addVolume("4A21-0000", removable = true)
        ShadowEnvironment.setExternalStorageDirectory(builtIn.toPath())

        assertEquals(builtIn, InternalStorage.getDirectory(context))
    }

    @Test
    fun findsTheBuiltInVolumeWhenTheSdCardIsPrimary() {
        val sdCard = addVolume("4A21-0000", removable = true)
        val builtIn = addVolume("emulated", removable = false)
        ShadowEnvironment.setExternalStorageDirectory(sdCard.toPath())

        assertEquals(sdCard, Environment.getExternalStorageDirectory())
        assertEquals(builtIn, InternalStorage.getDirectory(context))
    }

    @Test
    fun keepsThePrimaryVolumeWhenNoBuiltInVolumeIsFound() {
        val sdCard = addVolume("4A21-0000", removable = true)
        ShadowEnvironment.setExternalStorageDirectory(sdCard.toPath())

        assertEquals(sdCard, InternalStorage.getDirectory(context))
    }

    private fun addVolume(
        name: String,
        removable: Boolean,
    ): File {
        val root = storage.newFolder(name)
        val appDirectory = File(root, "Android/data/${context.packageName}/files")
        appDirectories.add(appDirectory)
        for (directory in listOf(root, appDirectory)) {
            ShadowEnvironment.setExternalStorageRemovable(directory, removable)
            ShadowEnvironment.setExternalStorageEmulated(directory, !removable)
        }
        return root
    }
}
