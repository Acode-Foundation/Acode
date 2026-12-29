package com.foxdebug.acode.ftp

import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import com.foxdebug.acode.runtime.webview.AppWebView
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class FtpTest {
    private val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    private val ftp = Ftp()
    private val server = FtpTestServer()
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var view: AppWebView

    @Before
    fun startApp() {
        controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        view = controller.get().contentView.getChildAt(0) as AppWebView
    }

    @After
    fun stopApp() {
        server.close()
        controller.close()
        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
    }

    @Test
    fun requestsExplicitTlsBeforeSendingCredentials() {
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { refusing ->
            refusing.soTimeout = 5000
            val result = Result()
            ftp.connect(profile(refusing.localPort, "ftps"), result, true)

            refusing.accept().use { control ->
                control.soTimeout = 5000
                val commands = control.getInputStream().bufferedReader()
                control.getOutputStream().write("220 Ready\r\n".toByteArray())
                val firstCommand = commands.readLine()
                control.getOutputStream().write("530 Login refused\r\n".toByteArray())

                assertEquals(Payload.Status.ERROR.ordinal, result.await().getStatus())
                assertEquals("AUTH TLS", firstCommand)
            }
        }
    }

    @Test
    fun sharesOneLoginBetweenParallelConnects() {
        val results = List(4) { Result().also { ftp.connect(profile(server.port), it) } }

        results.forEach { assertEquals(Payload.Status.OK.ordinal, it.await().getStatus()) }
        assertEquals(1, server.logins.get())
    }

    @Test
    fun keepsUtf8NamesAfterReconnecting() {
        repeat(2) {
            // The server answers 550, which makes the next connect() reconnect.
            val deleted = Result()
            ftp.deleteFile(JSONArray().put(connect()).put("/café.txt"), deleted)
            deleted.await()
        }

        assertEquals(2, server.logins.get())
        assertEquals(2, server.commands.count { it == "DELE /café.txt" })
    }

    @Test
    fun reportsAFailedListingInsteadOfAnEmptyFolder() {
        val id = connect()
        server.listReply = "426 Transfer failed"
        val listed = Result()
        ftp.listDirectory(JSONArray().put(id).put("/"), listed)

        assertEquals(Payload.Status.ERROR.ordinal, listed.await().getStatus())
    }

    @Test
    fun dropsTheConnectionAfterAnInterruptedDownload() {
        val id = connect()
        val client = ftp.ftpProfiles.getValue(id)
        val downloaded = Result()
        val local = File.createTempFile("ftp", null).apply { deleteOnExit() }
        ftp.downloadFile(JSONArray().put(id).put("/a.txt").put(local.toURI().toString()), downloaded)

        assertEquals(Payload.Status.ERROR.ordinal, downloaded.await().getStatus())
        assertFalse(client.isConnected)
    }

    private fun connect(): String {
        val connected = Result()
        ftp.connect(profile(server.port), connected)
        assertEquals(Payload.Status.OK.ordinal, connected.await().getStatus())
        return ftp.ftpProfiles.keys.first()
    }

    private fun profile(port: Int, security: String = "ftp") = JSONArray()
        .put("127.0.0.1")
        .put(port)
        .put("user")
        .put("password")
        .put("passive")
        .put(security)
        .put("utf8")

    private inner class Result : Callback(1, view) {
        private val payloads = LinkedBlockingQueue<Payload>()

        override fun sendPayload(payload: Payload) {
            payloads.add(payload)
        }

        fun await(): Payload {
            val payload = payloads.poll(5, TimeUnit.SECONDS)
            assertNotNull("No reply from the FTP service", payload)
            return payload!!
        }
    }
}
