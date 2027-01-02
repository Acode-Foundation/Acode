package com.foxdebug.acode.runtime.webview

import android.app.Activity
import android.content.pm.PackageManager.PERMISSION_GRANTED
import androidx.core.content.ContextCompat

/** Requests Android's permissions when they are needed, rather than at startup. */
class PermissionPrompt(private val activity: Activity) {
    private val requests = ArrayDeque<Request>()

    /** Nothing can be shown over an activity that is gone, though its page may still run. */
    val canAsk: Boolean get() = !activity.isFinishing && !activity.isDestroyed

    fun isGranted(permission: String): Boolean =
        ContextCompat.checkSelfPermission(activity, permission) == PERMISSION_GRANTED

    /** Calls back right away if there is nothing left to ask. */
    fun request(permissions: List<String>, onAnswer: () -> Unit) {
        if (permissions.all(::isGranted)) return onAnswer()
        requests.add(Request(permissions, onAnswer))
        if (requests.size == 1) askNext()
    }

    /** @return whether the result belongs to one of this class's requests */
    fun onResult(code: Int): Boolean {
        if (code != REQUEST_CODE) return false
        if (requests.isNotEmpty()) answerFirst()
        return true
    }

    /** Android refuses a request that is made while it still shows another one. */
    private fun askNext() {
        val permissions = requests.firstOrNull()?.permissions ?: return
        val missing = permissions.filterNot(::isGranted)
        if (missing.isEmpty() || !canAsk) answerFirst()
        else activity.requestPermissions(missing.toTypedArray(), REQUEST_CODE)
    }

    private fun answerFirst() {
        requests.first().onAnswer()
        requests.removeFirst()
        askNext()
    }

    private class Request(val permissions: List<String>, val onAnswer: () -> Unit)

    companion object {
        /** Below the codes of [com.foxdebug.acode.runtime.Host] */
        private const val REQUEST_CODE = 30000
    }
}
