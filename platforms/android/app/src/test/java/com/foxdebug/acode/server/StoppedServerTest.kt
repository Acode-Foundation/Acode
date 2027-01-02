package com.foxdebug.acode.server

import android.app.Application
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import com.foxdebug.acode.runtime.webview.AppWebView
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class StoppedServerTest {
    @Test
    fun aRequestStopsWaitingForItsAnswer() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        try {
            Robolectric.buildActivity(MainActivity::class.java).create().use { checkRequest(it.get()) }
        } finally {
            Thread.setDefaultUncaughtExceptionHandler(previousHandler)
        }
    }

    private fun checkRequest(activity: MainActivity) {
        val port = ServerSocket(0).use { it.localPort }
        val received = CountDownLatch(1)
        var worker: Thread? = null
        var message = ""
        val server = NanoHTTPDWebserver(port, activity)
        server.onRequestCallbackContext = object : Callback(1, activity.contentView.getChildAt(0) as AppWebView) {
            override fun sendPayload(payload: Payload) {
                message = payload.toJSON(1, 1).toString()
                worker = Thread.currentThread()
                received.countDown()
            }
        }
        server.start()
        Socket("127.0.0.1", port).use { socket ->
            socket.getOutputStream().write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n".toByteArray())
            assertTrue(received.await(5, TimeUnit.SECONDS))
            assertTrue(worker!!.isAlive)
            val headers = JSONObject(message).getJSONObject("data").getJSONObject("headers")
            assertEquals("localhost", headers.getString("host"))
            server.stop()
            worker!!.join(5000)
            assertFalse(worker!!.isAlive)
        }
    }
}
