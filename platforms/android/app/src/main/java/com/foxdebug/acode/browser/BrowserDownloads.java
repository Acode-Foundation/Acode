package com.foxdebug.acode.browser;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.util.Log;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

/** Confirms and starts downloads requested by the previewed page. */
class BrowserDownloads implements DownloadListener {

  private static final String TAG = "BrowserDownloads";

  private final Activity activity;
  private final PageDownloads pageDownloads;

  BrowserDownloads(Activity activity, WebView webView) {
    this.activity = activity;
    this.pageDownloads = new PageDownloads(activity, webView, this);
    webView.setDownloadListener(this);
  }

  @Override
  public void onDownloadStart(
    String url,
    String userAgent,
    String contentDisposition,
    String mimeType,
    long contentLength
  ) {
    if (PageDownloads.isPageUrl(url)) {
      pageDownloads.request(url, mimeType);
      return;
    }

    if (!URLUtil.isNetworkUrl(url)) {
      showToast("This download type is not supported");
      return;
    }

    String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
    confirm(
      fileName,
      () -> enqueue(url, userAgent, mimeType, fileName),
      () -> {}
    );
  }

  void cancelAll() {
    pageDownloads.cancelAll();
  }

  private void enqueue(
    String url,
    String userAgent,
    String mimeType,
    String fileName
  ) {
    try {
      DownloadManager.Request request = new DownloadManager.Request(
        Uri.parse(url)
      );
      request.setMimeType(mimeType);
      request.addRequestHeader("User-Agent", userAgent);
      request.setDescription("Downloading file...");
      request.setTitle(fileName);
      request.allowScanningByMediaScanner();
      request.setNotificationVisibility(
        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
      );
      request.setDestinationInExternalPublicDir(
        Environment.DIRECTORY_DOWNLOADS,
        fileName
      );

      DownloadManager manager = (DownloadManager) activity.getSystemService(
        Context.DOWNLOAD_SERVICE
      );
      manager.enqueue(request);
      showToast("Download started...");
    } catch (Exception error) {
      Log.e(TAG, "Download failed", error);
      showToast("Download failed");
    }
  }

  void confirm(String fileName, Runnable accept, Runnable reject) {
    if (activity.isFinishing() || activity.isDestroyed()) {
      reject.run();
      return;
    }

    new AlertDialog.Builder(activity)
      .setTitle("Download file")
      .setMessage("Do you want to download \"" + fileName + "\"?")
      .setPositiveButton("Yes", (dialog, which) -> accept.run())
      .setNegativeButton("Cancel", (dialog, which) -> reject.run())
      .setOnCancelListener(dialog -> reject.run())
      .show();
  }

  void showToast(String message) {
    activity.runOnUiThread(() ->
      Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
    );
  }
}
