package com.foxdebug.acode.runtime.webview

import android.app.AlertDialog
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceRequest
import android.webkit.WebView
import com.foxdebug.acode.MainActivity
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class ExternalPagesTest {
    private val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var appWebView: AppWebView

    @Before
    fun startApp() {
        controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        appWebView = controller.get().contentView.getChildAt(0) as AppWebView
        while (nextStartedActivity() != null) Unit
    }

    @After
    fun stopApp() {
        controller.close()
        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
    }

    @Test
    fun tappedPopupOpensTheBrowserWithoutAsking() {
        val popup = createPopup(isUserGesture = true)
        assertNotSame(appWebView, popup)
        assertTrue(navigate(popup, SITE))
        assertOpened(SITE)
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(shadowOf(popup).wasDestroyCalled())
    }

    @Test
    fun untappedPopupAsksFirst() {
        navigate(createPopup(isUserGesture = false), SITE)
        assertNull(nextStartedActivity())
        answer(AlertDialog.BUTTON_POSITIVE)
        assertOpened(SITE)
    }

    @Test
    fun decliningAnUntappedPopupOpensNothingAndLaterOnesStillAsk() {
        navigate(createPopup(isUserGesture = false), SITE)
        val first = ShadowAlertDialog.getLatestAlertDialog()
        navigate(createPopup(isUserGesture = false), "https://example.org/")
        assertSame(first, ShadowAlertDialog.getLatestAlertDialog())
        answer(AlertDialog.BUTTON_NEGATIVE)
        assertNull(nextStartedActivity())

        navigate(createPopup(isUserGesture = false), SITE)
        assertNotSame(first, ShadowAlertDialog.getLatestAlertDialog())
    }

    @Test
    fun blankPopupWaitsForItsRealUrl() {
        val popup = createPopup(isUserGesture = true)
        assertFalse(navigate(popup, "about:blank"))
        assertNull(nextStartedActivity())
        navigate(popup, SITE)
        assertOpened(SITE)
    }

    @Test
    fun appNeverNavigatesAwayFromItsOwnPage() {
        assertTrue(navigate(appWebView, SITE))
        assertOpened(SITE)
        assertTrue(navigate(appWebView, "http://localhost:8158/"))
        assertOpened("http://localhost:8158/")
        assertFalse(navigate(appWebView, "https://localhost/index.html"))
        assertFalse(navigate(appWebView, SITE, isMainFrame = false))
        assertNull(nextStartedActivity())
    }

    @Test
    fun formPostsCannotReplaceTheApp() {
        val client = appWebView.webViewClient
        val post = Request(Uri.parse(SITE), mainFrame = true)
        assertEquals(204, client.shouldInterceptRequest(appWebView, post)!!.statusCode)
        val iframe = Request(Uri.parse(SITE), mainFrame = false)
        assertNull(client.shouldInterceptRequest(appWebView, iframe))
    }

    @Test
    fun abandonedBlankPopupsAreReleased() {
        val popups = List(10) { createPopup(isUserGesture = false) }
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(6, popups.count { shadowOf(it).wasDestroyCalled() })
        navigate(popups.last(), SITE)
        answer(AlertDialog.BUTTON_POSITIVE)
        assertOpened(SITE)
    }

    @Test
    fun onlyTheAppOriginCountsAsAnAppPage() {
        assertTrue(ExternalPages.isAppPage(Uri.parse("https://localhost/index.html")))
        listOf(
            "http://localhost/",
            "https://localhost:8443/",
            "https://localhost@example.com/",
            "https://localhost.example.com/",
        ).forEach { assertFalse(it, ExternalPages.isAppPage(Uri.parse(it))) }
    }

    private fun createPopup(isUserGesture: Boolean): WebView {
        val transport = appWebView.WebViewTransport()
        val message = Handler(Looper.getMainLooper()).obtainMessage(0, transport)
        appWebView.webChromeClient!!.onCreateWindow(appWebView, false, isUserGesture, message)
        return transport.webView!!
    }

    private fun navigate(view: WebView, url: String, isMainFrame: Boolean = true): Boolean =
        view.webViewClient.shouldOverrideUrlLoading(view, Request(Uri.parse(url), isMainFrame))

    private fun answer(button: Int) {
        ShadowAlertDialog.getLatestAlertDialog().getButton(button).performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun assertOpened(url: String) {
        val intent = requireNotNull(nextStartedActivity())
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals(Uri.parse(url), intent.data)
    }

    private fun nextStartedActivity(): Intent? = shadowOf(controller.get()).nextStartedActivity

    private class Request(private val uri: Uri, private val mainFrame: Boolean) : WebResourceRequest {
        override fun getUrl() = uri
        override fun isForMainFrame() = mainFrame
        override fun isRedirect() = false
        override fun hasGesture() = true
        override fun getMethod() = "GET"
        override fun getRequestHeaders() = emptyMap<String, String>()
    }

    companion object {
        private const val SITE = "https://example.com/login"
    }
}
