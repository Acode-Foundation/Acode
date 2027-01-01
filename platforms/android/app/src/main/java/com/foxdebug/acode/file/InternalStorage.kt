package com.foxdebug.acode.file

import android.content.Context
import android.os.Environment
import android.util.Log
import java.io.File

object InternalStorage {
    private const val LOG_TAG = "InternalStorage"

    /**
     * Some vendors (EMUI's "Default location") let the user make the SD card the primary
     * external storage, so the primary volume is not always the built-in one.
     */
    @JvmStatic
    fun getDirectory(context: Context): File {
        val primary = Environment.getExternalStorageDirectory()

        return try {
            if (Environment.isExternalStorageRemovable(primary)) findBuiltIn(context) ?: primary else primary
        } catch (error: IllegalArgumentException) {
            Log.w(LOG_TAG, "Unable to match a path to a storage volume", error)
            primary
        }
    }

    private fun findBuiltIn(context: Context) =
        context
            .getExternalFilesDirs(null)
            .filterNotNull()
            .firstOrNull { Environment.isExternalStorageEmulated(it) && !Environment.isExternalStorageRemovable(it) }
            ?.let { File(it.path.substringBefore("/Android/data/")) }
}
