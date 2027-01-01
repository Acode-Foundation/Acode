package com.foxdebug.acode.sdcard

import android.net.Uri
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import com.foxdebug.acode.runtime.ServiceName
import com.foxdebug.acode.runtime.webview.AppWebView
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val FILE = "content://test.documents/document/notes.txt"
private const val TEXT = "héllo"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class FileSaveTest {
    private val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    private val events = Collections.synchronizedList(mutableListOf<String>())
    private val saves =
        mapOf(
            "write" to JSONArray(listOf(FILE, TEXT, false)),
            "write bytes" to JSONArray(listOf(FILE, "aMOpbGxv", true)),
            "writeText" to JSONArray(listOf(FILE, TEXT, "UTF-8")),
        )
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var view: AppWebView
    private lateinit var sdcard: SDcard

    @Before
    fun startApp() {
        controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        view = controller.get().contentView.getChildAt(0) as AppWebView
        sdcard = view.bridge!!.getService(ServiceName.SD_CARD) as SDcard
    }

    @After
    fun stopApp() {
        controller.close()
        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
    }

    @Test
    fun reportsSuccessOnceTheStreamIsClosed() {
        for (name in saves.keys) {
            val stream = FakeStream()
            assertEquals(name, listOf("open", "write", "close", "success"), save(name) { stream })
            assertEquals(name, TEXT, stream.content.toString("UTF-8"))
        }
    }

    @Test
    fun reportsAnErrorWhenWritingFails() {
        for (name in saves.keys) {
            val result = save(name) { FakeStream(failsToWrite = true) }
            assertEquals(name, listOf("open", "write", "close", "error"), result)
        }
    }

    @Test
    fun reportsAnErrorWhenClosingFails() {
        for (name in saves.keys) {
            val result = save(name) { FakeStream(failsToClose = true) }
            assertEquals(name, listOf("open", "write", "close", "error"), result)
        }
    }

    @Test
    fun reportsAnErrorWhenTheFileCannotBeOpened() {
        for (name in saves.keys) {
            val result = save(name) { throw SecurityException("Permission denied") }
            assertEquals(name, listOf("open", "error"), result)
        }
    }

    private fun save(name: String, open: () -> OutputStream): List<String> {
        events.clear()
        shadowOf(controller.get().contentResolver).registerOutputStreamSupplier(Uri.parse(FILE)) {
            events += "open"
            open()
        }
        val result = Result()
        sdcard.execute(name.substringBefore(" "), saves.getValue(name), result)
        assertTrue(name, result.isReported.await(5, TimeUnit.SECONDS))
        return events.toList()
    }

    private inner class FakeStream(
        private val failsToWrite: Boolean = false,
        private val failsToClose: Boolean = false,
    ) : OutputStream() {
        val content = ByteArrayOutputStream()

        override fun write(byte: Int) = write(byteArrayOf(byte.toByte()))

        override fun write(bytes: ByteArray, offset: Int, length: Int) {
            events += "write"
            if (failsToWrite) throw IOException("No space left on device")
            content.write(bytes, offset, length)
        }

        override fun close() {
            events += "close"
            if (failsToClose) throw IOException("No space left on device")
        }
    }

    private inner class Result : Callback(1, view) {
        val isReported = CountDownLatch(1)

        override fun sendPayload(payload: Payload) {
            events += if (payload.getStatus() == Payload.Status.OK.ordinal) "success" else "error"
            isReported.countDown()
        }
    }
}
