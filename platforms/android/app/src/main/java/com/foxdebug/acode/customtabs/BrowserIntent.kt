package com.foxdebug.acode.customtabs

import android.content.Intent

object BrowserIntent {
    @JvmStatic
    fun withBrowserSelector(intent: Intent): Intent = intent.apply {
        // Resolve a browser rather than re-entering Acode through a verified App Link.
        selector = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER)
    }
}
