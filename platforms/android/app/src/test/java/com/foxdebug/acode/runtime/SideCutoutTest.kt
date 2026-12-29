package com.foxdebug.acode.runtime

import android.app.Application
import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import androidx.core.graphics.Insets
import androidx.core.view.DisplayCutoutCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.webview.AppWebView
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class SideCutoutTest {
    @Test
    fun keepsTheRootClearOfASideCutoutExceptInFullscreen() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        try {
            Robolectric.buildActivity(MainActivity::class.java).create().use { controller ->
                val content = controller.get().contentView
                val root = content.parent as View
                val webView = content.getChildAt(0) as AppWebView
                var reported: Insets? = null
                ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
                    reported = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
                    insets
                }

                ViewCompat.dispatchApplyWindowInsets(content, landscapeInsets())
                assertEquals(CUTOUT, root.paddingLeft)
                assertEquals(0, root.paddingRight)
                val margins = webView.layoutParams as ViewGroup.MarginLayoutParams
                assertEquals(0, margins.leftMargin)
                assertEquals(NAVIGATION_BAR, margins.rightMargin)
                assertEquals(STATUS_BAR, margins.topMargin)
                assertEquals(Insets.NONE, reported)

                val chrome = webView.webChromeClient as WebChromeClient
                chrome.onShowCustomView(View(controller.get())) {}
                ViewCompat.dispatchApplyWindowInsets(content, landscapeInsets())
                assertEquals(0, root.paddingLeft)

                chrome.onHideCustomView()
                ViewCompat.dispatchApplyWindowInsets(content, landscapeInsets())
                assertEquals(CUTOUT, root.paddingLeft)
            }
        } finally {
            Thread.setDefaultUncaughtExceptionHandler(previousHandler)
        }
    }

    private fun landscapeInsets() = WindowInsetsCompat.Builder()
        .setSystemWindowInsets(Insets.of(CUTOUT, STATUS_BAR, NAVIGATION_BAR, 0))
        .setStableInsets(Insets.of(CUTOUT, STATUS_BAR, NAVIGATION_BAR, 0))
        .setDisplayCutout(
            DisplayCutoutCompat(
                Insets.of(CUTOUT, 0, 0, 0),
                Rect(0, 400, CUTOUT, 500),
                null,
                null,
                null,
                Insets.NONE,
            )
        )
        .build()

    companion object {
        private const val CUTOUT = 136
        private const val STATUS_BAR = 74
        private const val NAVIGATION_BAR = 126
    }
}
