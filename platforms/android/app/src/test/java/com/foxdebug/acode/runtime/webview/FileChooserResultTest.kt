package com.foxdebug.acode.runtime.webview

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [29])
class FileChooserResultTest {
    @Test
    fun returnsEveryImageUriFromClipData() {
        val first = Uri.parse("content://images/1")
        val second = Uri.parse("content://images/2")
        val intent = clipDataIntent(first, second)

        val result = FileChooserResult.parse(Activity.RESULT_OK, intent)

        assertEquals(listOf(first, second), result?.toList())
    }

    @Test
    fun prefersClipDataOverSingleDataUri() {
        val first = Uri.parse("content://images/1")
        val second = Uri.parse("content://images/2")
        val intent = clipDataIntent(first, second)
        intent.data = Uri.parse("content://images/single")

        val result = FileChooserResult.parse(Activity.RESULT_OK, intent)

        assertEquals(listOf(first, second), result?.toList())
    }

    @Test
    fun fallsBackToDataUri() {
        val uri = Uri.parse("content://images/1")
        val intent = Intent().apply { data = uri }

        val result = FileChooserResult.parse(Activity.RESULT_OK, intent)

        assertEquals(listOf(uri), result?.toList())
    }

    @Test
    fun returnsNullWithoutSelection() {
        assertNull(FileChooserResult.parse(Activity.RESULT_CANCELED, clipDataIntent(Uri.parse("content://images/1"))))
        assertNull(FileChooserResult.parse(Activity.RESULT_OK, null))
        assertNull(FileChooserResult.parse(Activity.RESULT_OK, Intent()))
    }

    private fun clipDataIntent(vararg uris: Uri): Intent {
        val clipData = ClipData(
            "images",
            arrayOf("image/*"),
            ClipData.Item(uris.first()),
        )
        uris.drop(1).forEach { clipData.addItem(ClipData.Item(it)) }
        return Intent().apply { this.clipData = clipData }
    }
}
