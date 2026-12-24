package com.foxdebug.acode.browser

import android.app.Activity
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Downloads blob: and data: URLs. They only exist inside the page, so
 * browser-downloads.js reads them there and streams the bytes back.
 */
internal class PageDownloads(
    private val activity: Activity,
    private val webView: WebView,
    private val downloads: BrowserDownloads,
) {
    private val script =
        activity.assets
            .open(SCRIPT_ASSET)
            .bufferedReader()
            .use { it.readText() }
    private val runsAtDocumentStart =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    private val files = ConcurrentHashMap<String, DownloadsFile>()

    init {
        webView.addJavascriptInterface(PageBridge(), BRIDGE_NAME)
        if (runsAtDocumentStart) {
            WebViewCompat.addDocumentStartJavaScript(webView, script, setOf("*"))
        }
    }

    /** Older WebViews cannot run scripts at document start, so inject it as the page loads. */
    fun installFallbackScript() {
        if (!runsAtDocumentStart) webView.evaluateJavascript(script, null)
    }

    fun request(
        url: String,
        mimeType: String?,
    ) {
        val token = UUID.randomUUID().toString()
        val claim = "acodeDownloads.claim(${JSONObject.quote(token)},${JSONObject.quote(url)})"

        webView.evaluateJavascript("$script\n$claim") { result ->
            val file = DownloadsFile(activity, parseString(result), mimeType)
            files[token] = file
            downloads.confirm(
                file.name,
                onAccept = { start(token) },
                onReject = {
                    cancel(token)
                    callPage("release", token)
                },
            )
        }
    }

    fun cancelAll() = files.keys.forEach(::cancel)

    private fun start(token: String) {
        val file = files[token]
        if (file == null) {
            downloads.showToast("Download failed")
            return
        }

        try {
            file.open()
            downloads.showToast("Download started...")
            callPage("send", token)
        } catch (error: Exception) {
            abort(token, error)
            callPage("release", token)
        }
    }

    private fun callPage(
        method: String,
        token: String,
    ) {
        webView.evaluateJavascript(
            "window.acodeDownloads?.$method(${JSONObject.quote(token)})",
            null,
        )
    }

    private fun cancel(token: String) {
        files.remove(token)?.discard()
    }

    private fun abort(
        token: String,
        error: Exception,
    ) {
        Log.e(TAG, "Download failed", error)
        cancel(token)
        downloads.showToast("Download failed")
    }

    private fun parseString(json: String): String =
        try {
            JSONTokener(json).nextValue() as? String ?: ""
        } catch (_: JSONException) {
            ""
        }

    /**
     * Any page can call these methods, so they only act on files the user has
     * already agreed to download.
     */
    private inner class PageBridge {
        @JavascriptInterface
        fun write(
            token: String?,
            chunk: String?,
        ): Boolean = withOpenFile(token) { it.write(Base64.decode(chunk, Base64.DEFAULT)) }

        @JavascriptInterface
        fun finish(token: String?) {
            val isSaved =
                withOpenFile(token) {
                    it.save()
                    files.values.remove(it)
                }
            if (isSaved) downloads.showToast("Saved to Downloads")
        }

        @JavascriptInterface
        fun fail(token: String?) {
            withOpenFile(token) { throw IOException("The page could not read the file") }
        }

        private fun withOpenFile(
            token: String?,
            action: (DownloadsFile) -> Unit,
        ): Boolean {
            val file = token?.let(files::get)?.takeIf { it.isOpen } ?: return false
            return try {
                action(file)
                true
            } catch (error: Exception) {
                abort(token, error)
                false
            }
        }
    }

    companion object {
        private const val TAG = "PageDownloads"
        private const val SCRIPT_ASSET = "browser-downloads.js"
        private const val BRIDGE_NAME = "AcodeDownloadBridge"

        @JvmStatic
        fun isPageUrl(url: String): Boolean = url.startsWith("blob:") || url.startsWith("data:")
    }
}
