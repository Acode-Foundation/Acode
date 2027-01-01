package com.foxdebug.acode.runtime

import android.app.Application
import android.os.Looper
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.webview.AppWebView
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class BridgeAccessTest {
    private val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var view: AppWebView

    @Before
    fun startApp() {
        controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        view = controller.get().contentView.getChildAt(0) as AppWebView
    }

    @After
    fun stopApp() {
        controller.close()
        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
    }

    @Test
    fun callsWithoutThePageTokenNeverReachAService() {
        listOf(null, "", "guess").forEachIndexed { index, token ->
            assertFalse(call(token, id = 100L + index))
            assertFalse(hasReply(100L + index))
        }
    }

    @Test
    fun callsWithThePageTokenRun() {
        assertTrue(call(view.bridge!!.token, id = 200))
        assertTrue(hasReply(200))
    }

    @Test
    fun everyLaunchUsesANewToken() {
        assertNotEquals(view.bridge!!.token, Bridge(view, controller.get()).token)
    }

    private fun call(token: String?, id: Long): Boolean =
        view.bridge!!.exec(token, ServiceName.APP.key, "clearCache", "[]", id)

    private fun hasReply(id: Long): Boolean {
        shadowOf(Looper.getMainLooper()).idle()
        RuntimeBaseApplication.threadPoolSingle.submit {}.get(5, TimeUnit.SECONDS)
        shadowOf(Looper.getMainLooper()).idle()
        return shadowOf(view).lastEvaluatedJavascript?.contains("\"id\":$id") == true
    }
}
