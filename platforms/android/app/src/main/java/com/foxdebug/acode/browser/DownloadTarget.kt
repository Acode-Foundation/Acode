package com.foxdebug.acode.browser

import android.content.ContentResolver
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.contentValuesOf
import java.io.File
import java.io.IOException
import java.io.OutputStream

/** Where a download is written before it is published or deleted. */
internal interface DownloadTarget {
    val output: OutputStream

    fun publish()

    fun delete()
}

@RequiresApi(Build.VERSION_CODES.Q)
internal class MediaStoreTarget private constructor(
    private val resolver: ContentResolver,
    private val uri: Uri,
    override val output: OutputStream,
) : DownloadTarget {
    override fun publish() {
        val values = contentValuesOf(MediaStore.MediaColumns.IS_PENDING to 0)
        if (resolver.update(uri, values, null, null) == 0) {
            throw IOException("Cannot publish $uri")
        }
    }

    override fun delete() {
        resolver.delete(uri, null, null)
    }

    companion object {
        private const val DEFAULT_MIME_TYPE = "application/octet-stream"

        fun create(
            resolver: ContentResolver,
            name: String,
        ): MediaStoreTarget {
            val values =
                contentValuesOf(
                    MediaStore.MediaColumns.DISPLAY_NAME to name,
                    MediaStore.MediaColumns.MIME_TYPE to mimeTypeOf(name),
                    MediaStore.MediaColumns.IS_PENDING to 1,
                )
            val uri =
                resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IOException("Cannot create $name")

            try {
                val output = resolver.openOutputStream(uri) ?: throw IOException("Cannot open $name")
                return MediaStoreTarget(resolver, uri, output)
            } catch (error: Exception) {
                resolver.delete(uri, null, null)
                throw error
            }
        }

        // MediaStore appends another extension when the type does not match the name.
        private fun mimeTypeOf(name: String): String {
            val extension = File(name).extension.lowercase()
            return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
                ?: DEFAULT_MIME_TYPE
        }
    }
}

internal class DirectoryTarget private constructor(
    private val context: Context,
    private val file: File,
) : DownloadTarget {
    override val output: OutputStream = file.outputStream()

    override fun publish() = MediaScannerConnection.scanFile(context, arrayOf(file.path), null, null)

    override fun delete() {
        file.delete()
    }

    companion object {
        @Suppress("DEPRECATION")
        fun create(
            context: Context,
            name: String,
        ): DirectoryTarget {
            val directory =
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            directory.mkdirs()
            val file = candidateNames(name).map { File(directory, it) }.first(File::createNewFile)

            try {
                return DirectoryTarget(context, file)
            } catch (error: Exception) {
                file.delete()
                throw error
            }
        }

        private fun candidateNames(name: String): Sequence<String> {
            val base = name.substringBeforeLast('.')
            val suffix = name.removePrefix(base)
            return sequenceOf(name) + generateSequence(1) { it + 1 }.map { "$base ($it)$suffix" }
        }
    }
}
