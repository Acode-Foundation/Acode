package com.foxdebug.acode.customtabs

import android.content.ActivityNotFoundException
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
class BrowserIntentTest {
    @Test
    fun appLinkUrlsGetTheBrowserSelectorAndKeepTheirCustomTabOptions() {
        val url = Uri.parse("https://acode.app/plugin/acode.python?callback=app#details")
        val intent = Intent(Intent.ACTION_VIEW, url).putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
        assertSame(intent, BrowserIntent.withBrowserSelector(intent, url))
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals(url, intent.data)
        assertEquals(1, intent.getIntExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 0))

        val selector = requireNotNull(intent.selector)
        assertEquals(Intent.ACTION_MAIN, selector.action)
        assertEquals(setOf(Intent.CATEGORY_APP_BROWSER), selector.categories)
    }

    @Test
    fun urlsOutsideTheAppLinkKeepTheDefaultHandler() {
        listOf(
            "https://acode.app/profile/edit",
            "https://acode.app/pro?redirect=app",
            "https://example.com/plugin/acode.python",
            "market://details?id=com.foxdebug.acode",
            "mailto:hi@example.com",
        ).forEach {
            val uri = Uri.parse(it)
            val intent = BrowserIntent.withBrowserSelector(Intent(Intent.ACTION_VIEW, uri), uri)
            assertNull(it, intent.selector)
        }
    }

    @Test
    fun recognisesOnlyTheUrlsTheManifestAppLinkClaims() {
        assertTrue(BrowserIntent.isAppLink(Uri.parse("http://acode.app/plugin/x")))
        assertTrue(BrowserIntent.isAppLink(Uri.parse("https://ACODE.app/plugin/x/comments")))
        assertFalse(BrowserIntent.isAppLink(Uri.parse("https://acode.app/plugin")))
        assertFalse(BrowserIntent.isAppLink(Uri.parse("https://dev.acode.app/plugin/x")))
        assertFalse(BrowserIntent.isAppLink(Uri.parse("acode://plugin/install/x")))
    }

    @Test
    fun fallbackForAppLinksIsAChooserThatExcludesAcode() {
        val context = RuntimeEnvironment.getApplication()
        val appLink = Uri.parse("https://acode.app/plugin/x?callback=app")
        val fallback = BrowserIntent.fallback(context, appLink)
        assertEquals(Intent.ACTION_CHOOSER, fallback.action)
        @Suppress("DEPRECATION")
        val target = fallback.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        assertEquals(appLink, target?.data)
        assertTrue(fallback.hasExtra(Intent.EXTRA_EXCLUDE_COMPONENTS))

        val other = Uri.parse("https://example.com")
        val plain = BrowserIntent.fallback(context, other)
        assertEquals(Intent.ACTION_VIEW, plain.action)
        assertEquals(other, plain.data)
    }

    @Test
    fun openFallsBackToTheChooserWhenNoBrowserTakesTheAppLink() {
        val started = mutableListOf<Intent>()
        val context = object : ContextWrapper(RuntimeEnvironment.getApplication()) {
            override fun startActivity(intent: Intent) {
                started += intent
                if (intent.selector != null) throw ActivityNotFoundException()
            }
        }
        BrowserIntent.open(context, Uri.parse("https://acode.app/plugin/x"))
        assertEquals(2, started.size)
        assertEquals(Intent.ACTION_CHOOSER, started[1].action)
    }
}
