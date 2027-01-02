package com.foxdebug.acode.pageapis

import android.net.Uri
import android.os.Build
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.foxdebug.acode.bluetooth.WebBluetooth
import com.foxdebug.acode.runtime.webview.PagePermissions
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException

/**
 * An app that the user made.
 * @param id Names what belongs to it, such as its reminders
 * @param link Opens it
 * @param origin Where Acode serves it, such as `http://127.0.0.1:20001`
 */
class PageOwner(val id: String, val link: String, private val origin: String) {
    /** Its page can lead to others, even on the same phone, which are on their own again. */
    fun owns(page: Uri): Boolean = "${page.scheme}://${page.authority}" == origin
}

/** Gives the pages of a WebView the APIs whose JavaScript side is `src/pageApis`. */
class PageApis internal constructor(permissions: PagePermissions, owner: PageOwner?) :
    WebViewCompat.WebMessageListener {
    private val apis: Map<String, PageApi> = buildMap {
        put("notifications", NotificationApi(permissions, owner))
        // Before Android 10, apps can't join a network without changing the phone's settings
        if (Build.VERSION.SDK_INT >= 29) put("wifi", WifiApi(permissions.activity))
        // Before Android 12, finding devices needs the precise location
        if (Build.VERSION.SDK_INT >= 31) put("bluetooth", WebBluetooth(permissions))
    }

    override fun onPostMessage(
        view: WebView,
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        if (!isMainFrame) return
        // Pages can send anything, even something nested too deep to read
        val request = runCatching {
            PageRequest(JSONObject(message.data.orEmpty()), sourceOrigin, replyProxy)
        }.getOrElse {
            Log.w(TAG, "Ignored a malformed request")
            return
        }
        val (api, action) = "${request.params.optString("action")}.".split(".")
        if (api == "reset") {
            close()
            return request.reply()
        }
        if (!isSecure(sourceOrigin))
            return request.reject(PageApiError.notAllowed("Only secure pages can use this."))
        try {
            apis[api]?.handle(action, request)
        } catch (error: Exception) {
            Log.w(TAG, "Unable to do $api.$action", error)
            request.settle(Result.failure(error))
        }
    }

    fun close() = apis.values.forEach { it.close() }

    companion object {
        private const val TAG = "PageApis"
        private const val SCRIPT = "bundle/build/pageApis.js"
        private val EVERY_ORIGIN = setOf("*")
        private val LOCAL_HOSTS = setOf("localhost", "127.0.0.1")

        /**
         * Applies to the pages that load afterwards.
         * @return null if the device's WebView is too old
         */
        @JvmStatic
        @JvmOverloads
        fun attach(webView: WebView, permissions: PagePermissions, owner: PageOwner? = null): PageApis? {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
                !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
            ) return null
            return try {
                val script = webView.context.assets.open(SCRIPT).bufferedReader().use { it.readText() }
                val pageApis = PageApis(permissions, owner)
                val features = "window.acodePageFeatures=${JSONArray(pageApis.apis.keys)};"
                WebViewCompat.addWebMessageListener(webView, "acodePage", EVERY_ORIGIN, pageApis)
                WebViewCompat.addDocumentStartJavaScript(webView, features + script, EVERY_ORIGIN)
                pageApis
            } catch (error: IOException) {
                Log.e(TAG, "The script of the page APIs is missing", error)
                null
            }
        }

        /** Whether nobody could change the page on its way */
        private fun isSecure(origin: Uri): Boolean =
            origin.scheme == "https" || origin.host in LOCAL_HOSTS
    }
}
