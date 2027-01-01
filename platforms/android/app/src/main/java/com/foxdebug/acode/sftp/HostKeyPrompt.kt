package com.foxdebug.acode.sftp

import android.app.Activity
import android.app.AlertDialog
import java.util.concurrent.CompletableFuture
import java.util.concurrent.locks.ReentrantLock

/** Asks the user whether to trust a host key, and waits as long as they need. */
internal class HostKeyPrompt(private val activity: Activity) {
    private val turn = ReentrantLock()

    // Only used on the UI thread, so a dialog can't appear after close().
    private var dialog: AlertDialog? = null
    private var closed = false

    /** Connections run in parallel, but only one of them may ask at a time. */
    @Throws(InterruptedException::class)
    fun <T> takeTurn(ask: () -> T): T {
        turn.lockInterruptibly()
        try {
            return ask()
        } finally {
            turn.unlock()
        }
    }

    /** Closes the dialog when the waiting thread is interrupted. */
    @Throws(InterruptedException::class)
    fun confirm(title: String, message: String, acceptLabel: String): Boolean {
        val decision = CompletableFuture<Boolean>()
        activity.runOnUiThread { show(title, message, acceptLabel, decision) }
        try {
            return decision.get()
        } finally {
            activity.runOnUiThread { dialog?.dismiss() }
        }
    }

    /**
     * Rejects every key asked about from now on, for when the page goes away.
     * On the UI thread the dialog is gone on return, before its screen is.
     */
    fun close() = activity.runOnUiThread {
        closed = true
        dialog?.dismiss()
    }

    private fun show(
        title: String,
        message: String,
        acceptLabel: String,
        decision: CompletableFuture<Boolean>
    ) {
        if (closed || activity.isFinishing || activity.isDestroyed) {
            decision.complete(false)
            return
        }
        dialog = AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage(message)
            .setNegativeButton("Cancel", null)
            .setPositiveButton(acceptLabel) { _, _ -> decision.complete(true) }
            .setOnDismissListener { decision.complete(false) }
            .show()
    }
}
