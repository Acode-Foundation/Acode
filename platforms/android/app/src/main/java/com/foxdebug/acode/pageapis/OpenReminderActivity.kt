package com.foxdebug.acode.pageapis

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.webview.WebViewPlugin

/**
 * Opens the app of a reminder that the user taps. One that is still open only comes to the
 * front, as opening its link would close it first and lose what the user typed.
 */
class OpenReminderActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (WebViewPlugin.getInstance()?.bringToFront(intent.getStringExtra(OWNER)) != true) {
            startActivity(
                Intent(Intent.ACTION_VIEW, intent.data, this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
        finish()
    }

    companion object {
        const val OWNER = "owner"
    }
}
