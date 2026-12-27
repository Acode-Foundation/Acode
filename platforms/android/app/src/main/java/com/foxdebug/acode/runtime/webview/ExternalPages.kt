package com.foxdebug.acode.runtime.webview

import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.util.Log
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.foxdebug.acode.R
import com.foxdebug.acode.customtabs.BrowserIntent
import com.foxdebug.acode.runtime.BaseWebActivity

/** Keeps websites out of the app's WebView, which has the native bridge. */
class ExternalPages(private val activity: BaseWebActivity) {
    private val dialogs = Dialogs(activity)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val popups = mutableSetOf<WebView>()
    private var isAsking = false

    fun open(uri: Uri, isTapped: Boolean) {
        if (isTapped) launch(uri) else ask(uri)
    }

    /** Android only reveals a popup's URL to the WebView that receives it. */
    fun openPopup(resultMessage: Message, isTapped: Boolean) {
        if (popups.size >= MAX_POPUPS) close(popups.first())
        val popup = WebView(activity)
        popups.add(popup)
        popup.webViewClient = PopupClient(isTapped)
        popup.webChromeClient = object : WebChromeClient() {
            override fun onCloseWindow(window: WebView) = close(window)
        }
        (resultMessage.obj as WebView.WebViewTransport).webView = popup
        resultMessage.sendToTarget()
    }

    fun reset() {
        popups.toList().forEach(::close)
        dialogs.destroyLastDialog()
    }

    private fun ask(uri: Uri) {
        if (isAsking) return
        isAsking = true
        val message = activity.getString(R.string.open_in_browser, uri.host ?: uri.toString())
        dialogs.showConfirm(message) { accepted, _ ->
            if (!isAsking) return@showConfirm
            isAsking = false
            if (accepted) launch(uri)
        }
    }

    private fun launch(uri: Uri) {
        try {
            BrowserIntent.open(activity, uri)
        } catch (exception: Exception) {
            Log.e(TAG, "Unable to open ${uri.scheme} link", exception)
        }
    }

    private fun close(popup: WebView) {
        // A WebView can't be destroyed from inside its own callback.
        if (popups.remove(popup)) mainHandler.post(popup::destroy)
    }

    private inner class PopupClient(private val isTapped: Boolean) : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (!request.isForMainFrame || uri.scheme == "about") return false
            if (view in popups && !isAppPage(uri)) open(uri, isTapped)
            close(view)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            if (url != null && !url.startsWith("about:")) close(view)
        }
    }

    companion object {
        private const val TAG = "ExternalPages"
        private const val MAX_POPUPS = 4

        fun isAppPage(uri: Uri): Boolean = uri.scheme == "https" && uri.authority == "localhost"

        fun isWebsite(uri: Uri): Boolean =
            (uri.scheme == "https" || uri.scheme == "http") && !isAppPage(uri)
    }
}
