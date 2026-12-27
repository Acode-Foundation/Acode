package com.foxdebug.acode.runtime

import android.app.Application
import android.os.Looper
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.webview.AppWebView
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class RestrictedBackupStartupTest {
    @Test
    fun startsAndCompletesNativeCallsWithThePlainApplication() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        try {
            Robolectric.buildActivity(MainActivity::class.java).setup().use { controller ->
                val view = controller.get().contentView.getChildAt(0) as AppWebView
                view.bridge!!.exec(view.bridge!!.token, ServiceName.APP.key, "clearCache", "[]", CALLBACK_ID)
                shadowOf(Looper.getMainLooper()).idle()
                RuntimeBaseApplication.threadPoolSingle.submit {}.get(5, TimeUnit.SECONDS)
                shadowOf(Looper.getMainLooper()).idle()
                assertTrue(shadowOf(view).lastEvaluatedJavascript.contains("\"id\":$CALLBACK_ID"))
            }
        } finally {
            Thread.setDefaultUncaughtExceptionHandler(previousHandler)
        }
    }

    companion object {
        private const val CALLBACK_ID = 4242L
    }
}
