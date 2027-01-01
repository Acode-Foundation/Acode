package com.foxdebug.acode.sdcard

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.util.Log
import org.json.JSONObject

internal object DocumentStats {
    private val COLUMNS = arrayOf(
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_FLAGS,
    )

    /**
     * Reads the stats of a document with a single query. Returns null when its
     * provider can't answer that, and leaves out `canWrite` when the flags don't
     * confirm it, as some providers accept writes without saying so.
     */
    @JvmStatic
    fun query(context: Context, uri: Uri): JSONObject? = try {
        if (DocumentsContract.isDocumentUri(context, uri)) {
            context.contentResolver.query(uri, COLUMNS, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) read(context, uri, cursor) else null
            }
        } else {
            null
        }
    } catch (error: RuntimeException) {
        Log.w("SDcard", "Unable to query $uri", error)
        null
    }

    private fun read(context: Context, uri: Uri, cursor: Cursor): JSONObject {
        val type = cursor.string(Document.COLUMN_MIME_TYPE)
        val flags = cursor.long(Document.COLUMN_FLAGS)
        val isDirectory = type == Document.MIME_TYPE_DIR
        val isVirtual = flags.has(Document.FLAG_VIRTUAL_DOCUMENT)
        val isFile = !isDirectory && !type.isNullOrEmpty()

        val stats = JSONObject()
            .put("exists", true)
            .put("canRead", !type.isNullOrEmpty() && context.isGranted(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION))
            .put("name", cursor.string(Document.COLUMN_DISPLAY_NAME))
            .put("length", cursor.long(Document.COLUMN_SIZE))
            .put("type", type.takeUnless { isDirectory })
            .put("isFile", isFile)
            .put("isDirectory", isDirectory)
            .put("isVirtual", isVirtual)
            .put("lastModified", cursor.long(Document.COLUMN_LAST_MODIFIED))

        if (isDirectory) {
            stats.put("canWrite", false)
        } else if (
            !isVirtual &&
            flags.has(Document.FLAG_SUPPORTS_WRITE) &&
            context.isGranted(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        ) {
            stats.put("canWrite", true)
        }
        return stats
    }

    private fun Context.isGranted(uri: Uri, permission: Int) =
        checkCallingOrSelfUriPermission(uri, permission) == PackageManager.PERMISSION_GRANTED

    private fun Long.has(flag: Int) = this and flag.toLong() != 0L

    private fun Cursor.string(column: String): String? =
        getColumnIndex(column).takeIf { it >= 0 }?.let(::getString)

    private fun Cursor.long(column: String): Long =
        getColumnIndex(column).takeIf { it >= 0 && !isNull(it) }?.let(::getLong) ?: 0
}
