package com.foxdebug.acode.runtime.webview

import android.app.Activity
import android.content.Intent
import android.net.Uri

object FileChooserResult {
    @JvmStatic
    fun parse(resultCode: Int, data: Intent?): Array<Uri?>? {
        if (resultCode != Activity.RESULT_OK || data == null) return null

        data.clipData?.let { clipData ->
            val uris = mutableListOf<Uri?>()
            for (index in 0 until clipData.itemCount) {
                clipData.getItemAt(index).uri?.let(uris::add)
            }
            if (uris.isNotEmpty()) return uris.toTypedArray()
        }

        return data.data?.let { arrayOf<Uri?>(it) }
    }
}
