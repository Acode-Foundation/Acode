package com.foxdebug.acode.browser

import android.content.ContentProvider
import android.content.ContentUris
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import java.io.File
import java.io.FileNotFoundException

class FakeMediaProvider : ContentProvider() {
    class Entry(
        val name: String,
        val file: File,
        var isPending: Boolean,
    )

    val entries = linkedMapOf<Long, Entry>()
    var failsToOpen = false
    var failsToUpdate = false
    private var lastId = 0L

    override fun onCreate() = true

    override fun insert(
        uri: Uri,
        values: ContentValues?,
    ): Uri {
        requireNotNull(values)
        entries[++lastId] =
            Entry(
                values.getAsString(MediaStore.MediaColumns.DISPLAY_NAME),
                File.createTempFile("download", null).apply { deleteOnExit() },
                values.getAsInteger(MediaStore.MediaColumns.IS_PENDING) == 1,
            )
        return ContentUris.withAppendedId(uri, lastId)
    }

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int {
        if (failsToUpdate) return 0
        val entry = entries[ContentUris.parseId(uri)] ?: return 0
        entry.isPending = values?.getAsInteger(MediaStore.MediaColumns.IS_PENDING) == 1
        return 1
    }

    override fun delete(
        uri: Uri,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = if (entries.remove(ContentUris.parseId(uri)) != null) 1 else 0

    override fun openFile(
        uri: Uri,
        mode: String,
    ): ParcelFileDescriptor {
        if (failsToOpen) throw FileNotFoundException(uri.toString())
        return ParcelFileDescriptor.open(
            entries.getValue(ContentUris.parseId(uri)).file,
            ParcelFileDescriptor.parseMode(mode),
        )
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor? = null

    override fun getType(uri: Uri): String? = null
}
