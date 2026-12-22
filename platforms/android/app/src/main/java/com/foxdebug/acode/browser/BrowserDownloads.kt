package com.foxdebug.acode.browser

import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.os.Environment
import android.util.Log
import android.webkit.DownloadListener
import android.webkit.URLUtil
import android.webkit.WebView
import android.widget.Toast
import androidx.core.content.getSystemService
import androidx.core.net.toUri

/** Confirms and starts downloads requested by the previewed page. */
internal class BrowserDownloads(
    private val activity: Activity,
    webView: WebView,
) : DownloadListener {
    private val pageDownloads = PageDownloads(activity, webView, this)

    init {
        webView.setDownloadListener(this)
    }

    override fun onDownloadStart(
        url: String,
        userAgent: String?,
        contentDisposition: String?,
        mimeType: String?,
        contentLength: Long,
    ) {
        if (PageDownloads.isPageUrl(url)) {
            pageDownloads.request(url, mimeType)
            return
        }

        if (!URLUtil.isNetworkUrl(url)) {
            showToast("This download type is not supported")
            return
        }

        val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
        confirm(fileName, onAccept = { enqueue(url, userAgent, mimeType, fileName) })
    }

    fun onPageStarted() {
        pageDownloads.cancelAll()
        pageDownloads.installFallbackScript()
    }

    fun onPageFinished() = pageDownloads.installFallbackScript()

    fun cancelAll() = pageDownloads.cancelAll()

    fun confirm(
        fileName: String,
        onAccept: () -> Unit,
        onReject: () -> Unit = {},
    ) {
        if (activity.isFinishing || activity.isDestroyed) {
            onReject()
            return
        }

        AlertDialog
            .Builder(activity)
            .setTitle("Download file")
            .setMessage("Do you want to download \"$fileName\"?")
            .setPositiveButton("Yes") { _, _ -> onAccept() }
            .setNegativeButton("Cancel") { _, _ -> onReject() }
            .setOnCancelListener { onReject() }
            .show()
    }

    fun showToast(message: String) {
        activity.runOnUiThread {
            Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
        }
    }

    private fun enqueue(
        url: String,
        userAgent: String?,
        mimeType: String?,
        fileName: String,
    ) {
        try {
            val request =
                DownloadManager.Request(url.toUri()).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    setDescription("Downloading file...")
                    setTitle(fileName)
                    @Suppress("DEPRECATION")
                    allowScanningByMediaScanner()
                    setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED,
                    )
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                }
            checkNotNull(activity.getSystemService<DownloadManager>()).enqueue(request)
            showToast("Download started...")
        } catch (error: Exception) {
            Log.e(TAG, "Download failed", error)
            showToast("Download failed")
        }
    }

    private companion object {
        const val TAG = "BrowserDownloads"
    }
}
