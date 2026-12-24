package com.foxdebug.acode.browser

import android.content.Context
import android.os.Build
import android.webkit.URLUtil
import java.io.IOException

/**
 * A file in the public Downloads directory. Saving and discarding are both
 * final: whichever happens first wins, so a late cancellation never deletes a
 * saved file.
 */
internal class DownloadsFile(
    context: Context,
    requestedName: String,
    mimeType: String?,
) {
    val name = resolveName(requestedName, mimeType)
    private val context = context.applicationContext
    private var target: DownloadTarget? = null

    val isOpen: Boolean
        @Synchronized get() = target != null

    @Synchronized
    fun open() {
        target =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                MediaStoreTarget.create(context.contentResolver, name)
            } else {
                DirectoryTarget.create(context, name)
            }
    }

    @Synchronized
    fun write(bytes: ByteArray) = requireTarget().output.write(bytes)

    @Synchronized
    fun save() {
        requireTarget().run {
            output.close()
            publish()
        }
        target = null
    }

    @Synchronized
    fun discard() {
        target?.run {
            runCatching { output.close() }
            delete()
        }
        target = null
    }

    private fun requireTarget() = target ?: throw IOException("$name is not open")

    companion object {
        private val UNSAFE_CHARACTERS = Regex("""[\\/:*?"<>|\p{Cntrl}]""")

        fun resolveName(
            requestedName: String,
            mimeType: String?,
        ): String =
            requestedName
                .replace(UNSAFE_CHARACTERS, "_")
                .trimStart { it == '.' || it.isWhitespace() }
                .trimEnd()
                .ifEmpty { URLUtil.guessFileName("", null, mimeType) }
    }
}
