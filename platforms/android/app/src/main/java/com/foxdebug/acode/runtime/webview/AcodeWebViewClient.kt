package com.foxdebug.acode.runtime.webview

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.http.SslError
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.foxdebug.acode.BuildConfig
import com.foxdebug.acode.file.LocalFilesystemURL
import com.foxdebug.acode.runtime.BaseWebActivity
import com.foxdebug.acode.runtime.Bridge
import com.foxdebug.acode.runtime.ServiceName
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.URLConnection
import java.util.Arrays

class AcodeWebViewClient(
    private val activity: BaseWebActivity,
    private val bridge: Bridge,
    private val externalPages: ExternalPages,
) : WebViewClient() {
    override fun onReceivedSslError(
        view: WebView?,
        handler: SslErrorHandler,
        error: SslError?
    ) {
        if (BuildConfig.DEBUG) handler.proceed()
        else handler.cancel()
    }

    override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
        Log.e("AcodeWebViewClient","RenderProcessGone details: $detail")
        return super.onRenderProcessGone(view, detail)
    }

    override fun onPageStarted(
        view: WebView,
        url: String?,
        icon: Bitmap?
    ) {
        (view as AppWebView).resetChrome()
        bridge.reset()
        super.onPageStarted(view, url, icon)
    }

    override fun shouldOverrideUrlLoading(
        view: WebView?,
        request: WebResourceRequest
    ): Boolean {
        val uri = request.getUrl()
        if (!request.isForMainFrame()) return false
        if (ExternalPages.isAppPage(uri)) return false
        if (ExternalPages.isWebsite(uri)) {
            externalPages.open(uri, request.hasGesture())
            return true
        }
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (ignored: ActivityNotFoundException) {
        }
        return true
    }

    override fun shouldInterceptRequest(
        view: WebView?,
        request: WebResourceRequest
    ): WebResourceResponse? {
        val uri = request.getUrl()
        // Form posts skip shouldOverrideUrlLoading. An empty 204 keeps the current page.
        if (request.isForMainFrame && ExternalPages.isWebsite(uri)) return noContent()
        if ("https" != uri.getScheme() || "localhost" != uri.getHost()
        ) return null
        var path = uri.getPath()
        if (path == null || path == "/") path = APP_PAGE
        // Document ids contain encoded slashes that must stay encoded.
        if (path.startsWith(CONTENT_PATH)) path = uri.encodedPath!!
        val file = bridge.getService(ServiceName.FILE)
        val handler = file!!.pathHandler
        val response = handler!!
            .pathHandler!!
            .handle(path.substring(1))
        if (response != null) return response
        if (path == APP_PAGE && request.isForMainFrame) return appPage()
        if (listOf(*path.split("/".toRegex()).dropLastWhile { it.isEmpty() }
                .toTypedArray()).contains("..") ||
            path.indexOf('\u0000') != -1
        ) return missing()
        try {
            val stream = activity.getAssets().open("bundle" + path)
            var mime = if (path.endsWith(".js"))
                "application/javascript"
            else
                if (path.endsWith(".wasm"))
                    "application/wasm"
                else
                    URLConnection.guessContentTypeFromName(path)
            if (mime == null) mime = "application/octet-stream"
            return WebResourceResponse(
                mime,
                if (mime.startsWith("text/") || mime == "application/javascript")
                    "UTF-8"
                else
                    null,
                stream
            )
        } catch (exception: IOException) {
            return missing()
        }
    }

    private fun appPage(): WebResourceResponse {
        val html = activity.assets.open("bundle$APP_PAGE").bufferedReader().use { it.readText() }
        val page = html.replaceFirst(
            "<head>",
            "<head><meta name=\"bridge-token\" content=\"${bridge.token}\">",
        )
        return WebResourceResponse("text/html", "UTF-8", page.byteInputStream())
    }

    companion object {
        private const val APP_PAGE = "/index.html"
        private val CONTENT_PATH = "/${LocalFilesystemURL.fsNameToCdvKeyword("content")}/"

        private fun missing(): WebResourceResponse = emptyResponse(404, "Not Found")

        private fun noContent(): WebResourceResponse = emptyResponse(204, "No Content")

        private fun emptyResponse(status: Int, reason: String): WebResourceResponse {
            return WebResourceResponse(
                "text/plain",
                "UTF-8",
                status,
                reason,
                mutableMapOf<String?, String?>(),
                ByteArrayInputStream(ByteArray(0))
            )
        }
    }
}
