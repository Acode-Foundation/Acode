package com.foxdebug.acode.cursor

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.annotation.Keep
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Service
import org.json.JSONArray

/**
 * Plays the Quick Tools cursor controller's haptics through the platform's
 * own feedback constants, so they feel like the rest of the system and follow
 * the user's touch feedback setting.
 */
@Keep
class CursorController : Service() {
    override fun execute(action: String, args: JSONArray, callback: Callback): Boolean {
        if (action != ACTION_FEEDBACK) return false
        val view = webView
        val constant = feedbackConstant(args.optString(0))
        if (view != null && constant != null) {
            view.post { view.performHapticFeedback(constant) }
        }
        callback.success()
        return true
    }

    private fun feedbackConstant(kind: String): Int? = when (kind) {
        "tick" -> tick()
        "edge" -> reject()
        "select" -> HapticFeedbackConstants.LONG_PRESS
        "start" -> HapticFeedbackConstants.VIRTUAL_KEY
        "end" -> sinceOMr1(HapticFeedbackConstants.VIRTUAL_KEY_RELEASE)
        "confirm" -> confirm()
        else -> null
    }

    // TEXT_HANDLE_MOVE and CLOCK_TICK are silent on many devices, so caret
    // steps use the slider tick, falling back to the context-click tick.
    private fun tick(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            HapticFeedbackConstants.SEGMENT_TICK
        } else {
            HapticFeedbackConstants.CONTEXT_CLICK
        }

    private fun reject(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.REJECT
        } else {
            HapticFeedbackConstants.LONG_PRESS
        }

    private fun confirm(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            HapticFeedbackConstants.CONFIRM
        } else {
            HapticFeedbackConstants.VIRTUAL_KEY
        }

    private fun sinceOMr1(constant: Int): Int? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) constant else null

    private companion object {
        const val ACTION_FEEDBACK = "feedback"
    }
}
