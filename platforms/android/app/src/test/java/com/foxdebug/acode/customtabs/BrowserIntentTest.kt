package com.foxdebug.acode.customtabs

import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
class BrowserIntentTest {
    @Test
    fun browserSelectionPreservesTheUrlAndCustomTabOptionsButExcludesAppLinks() {
        val url = Uri.parse("https://acode.app/plugin/acode.python?callback=app#details")
        val intent = Intent(Intent.ACTION_VIEW, url).putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
        assertSame(intent, BrowserIntent.withBrowserSelector(intent))
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals(url, intent.data)
        assertEquals(1, intent.getIntExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 0))

        val appLink = IntentFilter(Intent.ACTION_VIEW).apply {
            addCategory(Intent.CATEGORY_DEFAULT)
            addCategory(Intent.CATEGORY_BROWSABLE)
            addDataScheme("https")
            addDataAuthority("acode.app", null)
        }
        val browser = IntentFilter(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_APP_BROWSER)
        }
        val selector = requireNotNull(intent.selector)
        assertFalse(appLink.match(selector.action, null, null, null, selector.categories, "test") >= 0)
        assertTrue(browser.match(selector.action, null, null, null, selector.categories, "test") >= 0)
    }
}
