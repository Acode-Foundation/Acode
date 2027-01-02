package com.foxdebug.acode.webview

import android.app.Activity
import android.graphics.Color
import android.os.Build
import android.view.View
import android.webkit.WebView
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray

/** Shows a page like an installed app: between the system bars, which take the page's color. */
internal class StandalonePage(activity: Activity, private val content: View) {
    private val bars = WindowCompat.getInsetsController(activity.window, activity.window.decorView)

    init {
        val window = activity.window
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        ViewCompat.setOnApplyWindowInsetsListener(content) { _, insets ->
            val covered = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            content.setPadding(covered.left, covered.top, covered.right, covered.bottom)
            insets
        }
        applyColor(Color.WHITE)
    }

    fun followPage(webView: WebView) {
        webView.evaluateJavascript(PAGE_COLOR) { result ->
            val color = runCatching { JSONArray(result) }.getOrNull() ?: return@evaluateJavascript
            applyColor(Color.rgb(color.getInt(0), color.getInt(1), color.getInt(2)))
        }
    }

    private fun applyColor(color: Int) {
        val isLight = ColorUtils.calculateLuminance(color) > 0.5
        content.setBackgroundColor(color)
        bars.isAppearanceLightStatusBars = isLight
        bars.isAppearanceLightNavigationBars = isLight
    }

    companion object {
        /** Painting the color turns any CSS color into red, green and blue. */
        private const val PAGE_COLOR = """
            (() => {
                const canvas = document.createElement("canvas");
                canvas.width = canvas.height = 1;
                const context = canvas.getContext("2d");
                const background = [document.documentElement, document.body]
                    .filter(Boolean)
                    .map((element) => getComputedStyle(element).backgroundColor)
                    .find((color) => color !== "rgba(0, 0, 0, 0)");
                for (const color of ["white", background]) {
                    if (color) context.fillStyle = color;
                    context.fillRect(0, 0, 1, 1);
                }
                return [...context.getImageData(0, 0, 1, 1).data];
            })()
        """
    }
}
