package com.foxdebug.acode.pageapis

import android.app.Activity
import android.app.Application
import android.net.Uri
import android.webkit.WebView
import androidx.webkit.JavaScriptExecutionException
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewOutcomeReceiver
import com.foxdebug.acode.runtime.webview.PagePermissions
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class PageApisTest {
    private val page = FakePage()
    private lateinit var activity: Activity
    private lateinit var apis: PageApis

    @Before
    fun openPage() {
        activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        apis = PageApis(PagePermissions(activity), null)
    }

    @Test
    fun malformedMessagesAreIgnored() {
        for (message in listOf("x", "", "[]", "{}", """{"id":"x"}""", """{"id":1,"a":${"[".repeat(100_000)}"""))
            send(message)
        assertTrue(page.answers.isEmpty())
    }

    @Test
    fun requestsThatLackSomethingAreRejected() {
        for (action in listOf("notifications.cancel", "wifi.connect"))
            send("""{"id":1,"action":"$action"}""")
        assertEquals(2, page.answers.count { it.has("error") })
    }

    @Test
    fun onlySecurePagesAreServed() {
        val request = """{"id":1,"action":"notifications.getAll"}"""
        send(request, origin = "http://example.com")
        assertEquals("NotAllowedError", page.answers.last().getJSONObject("error").getString("name"))
        for (origin in listOf("https://example.com", "http://127.0.0.1:20001", "http://localhost:3000")) {
            send(request, origin)
            assertTrue(origin, page.answers.last().has("result"))
        }
    }

    @Test
    fun anInsecurePageStillEndsWhatTheLastOneDid() {
        send("""{"id":1,"action":"reset"}""", origin = "http://example.com")
        assertTrue(page.answers.single().getBoolean("result"))
    }

    private fun send(message: String, origin: String = "https://example.com") = apis.onPostMessage(
        WebView(activity), WebMessageCompat(message), Uri.parse(origin), true, page)

    private class FakePage : JavaScriptReplyProxy() {
        val answers = mutableListOf<JSONObject>()
        override fun postMessage(message: String) { answers.add(JSONObject(message)) }
        override fun postMessage(message: ByteArray) = Unit
        override fun executeJavaScript(
            script: String,
            receiver: WebViewOutcomeReceiver<String, JavaScriptExecutionException>?,
        ) = Unit
    }
}
