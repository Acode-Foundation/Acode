package com.foxdebug.acode.pageapis

import android.app.Activity
import android.app.Application
import android.net.Uri
import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import com.foxdebug.acode.runtime.webview.PagePermissions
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

    @Test
    fun onlyPagesOfAnAppReachItsReminders() {
        val owner = PageOwner("notes", "acode://launcher/open/notes/key", "http://127.0.0.1:20001")
        apis = PageApis(PagePermissions(activity), owner)
        send("""{"id":1,"action":"notifications.schedule","reminder":"a","title":"A","at":9999999999999}""",
            "http://127.0.0.1:20001")
        val countFor = { origin: String ->
            send("""{"id":2,"action":"notifications.getAll"}""", origin)
            page.answers.last().getJSONArray("result").length()
        }
        assertEquals(1, countFor("http://127.0.0.1:20001"))
        assertEquals(0, countFor("http://127.0.0.1:8080"))
        assertEquals(0, countFor("https://127.0.0.1:20001"))
        send("""{"id":3,"action":"notifications.permission"}""", "http://127.0.0.1:8080")
        assertEquals("default", page.answers.last().get("result"))
    }

    private fun send(message: String, origin: String = "https://example.com") = apis.onPostMessage(
        WebView(activity), WebMessageCompat(message), Uri.parse(origin), true, page)
}
