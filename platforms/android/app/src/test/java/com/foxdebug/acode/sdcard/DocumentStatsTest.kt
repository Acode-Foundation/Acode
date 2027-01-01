package com.foxdebug.acode.sdcard

import android.content.ComponentName
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ProviderInfo
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val AUTHORITY = "test.documents"

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [29])
class DocumentStatsTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private val uri = DocumentsContract.buildDocumentUri(AUTHORITY, "notes")
    private lateinit var provider: FakeDocuments

    @Before
    fun setUp() {
        val info = ProviderInfo().apply {
            authority = AUTHORITY
            packageName = context.packageName
            name = FakeDocuments::class.java.name
        }
        provider = Robolectric.buildContentProvider(FakeDocuments::class.java).create(info).get()
        shadowOf(context.packageManager).apply {
            addOrUpdateProvider(info)
            addIntentFilterForProvider(
                ComponentName(info.packageName, info.name),
                IntentFilter(DocumentsContract.PROVIDER_INTERFACE),
            )
        }
        context.grantUriPermission(
            context.packageName,
            uri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
    }

    @Test
    fun readsEverythingInOneQueryWithoutOpeningTheFile() {
        val stats = DocumentStats.query(context, uri)!!

        assertEquals("notes.txt", stats.getString("name"))
        assertEquals("text/plain", stats.getString("type"))
        assertEquals(42, stats.getLong("length"))
        assertEquals(1000, stats.getLong("lastModified"))
        for (key in listOf("exists", "canRead", "canWrite", "isFile")) assertTrue(key, stats.getBoolean(key))
        for (key in listOf("isDirectory", "isVirtual")) assertFalse(key, stats.getBoolean(key))
        assertEquals(1, provider.queries)
        assertEquals(0, provider.opens)
    }

    @Test
    fun leavesWriteAccessOpenWhenTheFlagsDoNotConfirmIt() {
        provider.document[Document.COLUMN_FLAGS] = 0
        assertFalse(DocumentStats.query(context, uri)!!.has("canWrite"))

        provider.document.remove(Document.COLUMN_FLAGS)
        assertFalse(DocumentStats.query(context, uri)!!.has("canWrite"))
    }

    @Test
    fun describesDirectoriesLikeDocumentFile() {
        provider.document[Document.COLUMN_MIME_TYPE] = Document.MIME_TYPE_DIR
        val stats = DocumentStats.query(context, uri)!!

        assertTrue(stats.getBoolean("isDirectory"))
        assertFalse(stats.getBoolean("isFile"))
        assertFalse(stats.getBoolean("canWrite"))
        assertFalse(stats.has("type"))
    }

    @Test
    fun usesDefaultsForMissingValues() {
        provider.document[Document.COLUMN_SIZE] = null
        provider.document.remove(Document.COLUMN_LAST_MODIFIED)
        val stats = DocumentStats.query(context, uri)!!

        assertEquals(0, stats.getLong("length"))
        assertEquals(0, stats.getLong("lastModified"))
    }

    @Test
    fun givesUpOnFilesItCannotQuery() {
        assertNull(DocumentStats.query(context, Uri.parse("content://$AUTHORITY/shared/1")))

        provider.failure = IllegalArgumentException("Invalid column flags")
        assertNull(DocumentStats.query(context, uri))

        provider.failure = null
        provider.document.clear()
        assertNull(DocumentStats.query(context, uri))
    }
}

class FakeDocuments : ContentProvider() {
    val document = mutableMapOf<String, Any?>(
        Document.COLUMN_DISPLAY_NAME to "notes.txt",
        Document.COLUMN_MIME_TYPE to "text/plain",
        Document.COLUMN_SIZE to 42L,
        Document.COLUMN_LAST_MODIFIED to 1000L,
        Document.COLUMN_FLAGS to Document.FLAG_SUPPORTS_WRITE,
    )
    var failure: RuntimeException? = null
    var queries = 0
    var opens = 0

    override fun onCreate() = true

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor {
        queries++
        failure?.let { throw it }
        return MatrixCursor(document.keys.toTypedArray()).apply {
            if (document.isNotEmpty()) addRow(document.values.toTypedArray())
        }
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        opens++
        return null
    }

    override fun getType(uri: Uri): String? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0
}
