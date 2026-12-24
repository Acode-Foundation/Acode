package com.foxdebug.acode.customtabs

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri

object BrowserIntent {
    private const val APP_LINK_HOST = "acode.app"
    private const val APP_LINK_PATH_PREFIX = "/plugin/"

    /**
     * Only URLs that Acode's verified App Link claims would re-enter Acode, so only those
     * are steered to a browser; every other URL keeps the user's default handler.
     */
    @JvmStatic
    fun withBrowserSelector(intent: Intent, uri: Uri): Intent = intent.apply {
        if (isAppLink(uri)) {
            selector = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER)
        }
    }

    @JvmStatic
    fun open(context: Context, uri: Uri) {
        try {
            context.startActivity(withBrowserSelector(Intent(Intent.ACTION_VIEW, uri), uri))
        } catch (e: ActivityNotFoundException) {
            context.startActivity(fallback(context, uri))
        }
    }

    /**
     * Used when no browser declares CATEGORY_APP_BROWSER: a chooser over every VIEW handler
     * except Acode, so the link still opens without looping back through the App Link.
     */
    @JvmStatic
    fun fallback(context: Context, uri: Uri): Intent {
        val view = Intent(Intent.ACTION_VIEW, uri)
        if (!isAppLink(uri)) return view
        val ownActivities = context.packageManager
            .queryIntentActivities(view, 0)
            .map { it.activityInfo }
            .filter { it.packageName == context.packageName }
            .map { ComponentName(it.packageName, it.name) }
            .toTypedArray()
        return Intent.createChooser(view, null)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, ownActivities)
    }

    @JvmStatic
    fun isAppLink(uri: Uri): Boolean {
        val isWeb = when (uri.scheme?.lowercase()) {
            "http", "https" -> true
            else -> false
        }
        return isWeb &&
            APP_LINK_HOST.equals(uri.host, ignoreCase = true) &&
            uri.path?.startsWith(APP_LINK_PATH_PREFIX) == true
    }
}
