package com.foxdebug.acode.browser;

import android.app.Activity;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.apache.commons.io.IOUtils;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Downloads blob: and data: URLs. They only exist inside the page, so
 * browser-downloads.js reads them there and streams the bytes back.
 */
class PageDownloads {

  private static final String TAG = "PageDownloads";
  private static final String SCRIPT_ASSET = "browser-downloads.js";
  private static final String BRIDGE_NAME = "AcodeDownloadBridge";

  private final Activity activity;
  private final WebView webView;
  private final BrowserDownloads downloads;
  private final String script;
  private final Map<String, DownloadsFile> files = new ConcurrentHashMap<>();

  PageDownloads(Activity activity, WebView webView, BrowserDownloads downloads) {
    this.activity = activity;
    this.webView = webView;
    this.downloads = downloads;
    this.script = readScript();

    webView.addJavascriptInterface(new PageBridge(), BRIDGE_NAME);
    if (
      WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    ) {
      WebViewCompat.addDocumentStartJavaScript(
        webView,
        script,
        Collections.singleton("*")
      );
    }
  }

  static boolean isPageUrl(String url) {
    return url.startsWith("blob:") || url.startsWith("data:");
  }

  void request(String url, String mimeType) {
    String token = UUID.randomUUID().toString();
    String claim =
      script +
      "\nacodeDownloads.claim(" +
      JSONObject.quote(token) +
      "," +
      JSONObject.quote(url) +
      ")";

    webView.evaluateJavascript(
      claim,
      result -> {
        DownloadsFile file = new DownloadsFile(
          activity,
          parseString(result),
          mimeType
        );
        files.put(token, file);
        downloads.confirm(
          file.name,
          () -> start(token),
          () -> {
            cancel(token);
            callPage("release", token);
          }
        );
      }
    );
  }

  private void start(String token) {
    DownloadsFile file = files.get(token);
    if (file == null) {
      downloads.showToast("Download failed");
      return;
    }

    try {
      file.open();
      downloads.showToast("Download started...");
      callPage("send", token);
    } catch (Exception error) {
      abort(token, error);
      callPage("release", token);
    }
  }

  private void callPage(String method, String token) {
    webView.evaluateJavascript(
      "window.acodeDownloads?." + method + "(" + JSONObject.quote(token) + ")",
      null
    );
  }

  void cancelAll() {
    for (String token : files.keySet()) {
      cancel(token);
    }
  }

  private void cancel(String token) {
    DownloadsFile file = files.remove(token);
    if (file != null) file.discard();
  }

  private void abort(String token, Exception error) {
    Log.e(TAG, "Download failed", error);
    cancel(token);
    downloads.showToast("Download failed");
  }

  private String readScript() {
    try (InputStream input = activity.getAssets().open(SCRIPT_ASSET)) {
      return IOUtils.toString(input, StandardCharsets.UTF_8);
    } catch (IOException error) {
      throw new IllegalStateException("Missing " + SCRIPT_ASSET, error);
    }
  }

  private static String parseString(String json) {
    try {
      Object value = new JSONTokener(json).nextValue();
      return value instanceof String ? (String) value : "";
    } catch (JSONException error) {
      return "";
    }
  }

  /**
   * Any page can call these methods, so they only act on files the user has
   * already agreed to download.
   */
  private class PageBridge {

    @JavascriptInterface
    public boolean write(String token, String chunk) {
      DownloadsFile file = findOpenFile(token);
      if (file == null) return false;

      try {
        file.write(Base64.decode(chunk, Base64.DEFAULT));
        return true;
      } catch (Exception error) {
        abort(token, error);
        return false;
      }
    }

    @JavascriptInterface
    public void finish(String token) {
      DownloadsFile file = findOpenFile(token);
      if (file == null) return;

      try {
        file.save();
        files.remove(token);
        downloads.showToast("Saved to Downloads");
      } catch (Exception error) {
        abort(token, error);
      }
    }

    @JavascriptInterface
    public void fail(String token) {
      if (findOpenFile(token) == null) return;
      abort(token, new IOException("The page could not read the file"));
    }

    private DownloadsFile findOpenFile(String token) {
      DownloadsFile file = token == null ? null : files.get(token);
      return file != null && file.isOpen() ? file : null;
    }
  }
}
