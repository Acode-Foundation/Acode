package com.foxdebug.acode.runtime.webview

import android.Manifest.permission
import android.app.Activity
import android.app.AlertDialog
import android.net.Uri
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import com.foxdebug.acode.R

/**
 * Lets the pages of an activity use the camera, the microphone and the location
 * if the user allows it. Android asks only once for all of Acode, so each site
 * asks too, and keeps its answers until the activity closes.
 */
class PagePermissions @JvmOverloads constructor(
    val activity: Activity,
    val nameOf: (Uri) -> String = { it.host.orEmpty() },
    private val isTrusted: (Uri) -> Boolean = { false },
) {
    val prompt = PermissionPrompt(activity)
    private val answers = mutableMapOf<Pair<String, Access>, Boolean>()
    private val questions = ArrayDeque<Question>()
    private var dialog: AlertDialog? = null

    fun askForCapture(request: PermissionRequest) {
        val accesses = request.resources.mapNotNull(CAPTURES::get)
        if (accesses.size < request.resources.size) return request.deny()
        ask(Question(request.origin, accesses, request) { allowed ->
            if (allowed) request.grant(request.resources) else request.deny()
        })
    }

    fun askForLocation(origin: String, callback: GeolocationPermissions.Callback) {
        ask(Question(Uri.parse(origin), listOf(Access.LOCATION)) { allowed ->
            callback.invoke(origin, allowed, false)
        })
    }

    /** @param isOwnApp Whether the user made the page an app, which then only Android asks for */
    fun askForNotifications(origin: Uri, isOwnApp: Boolean, onAnswer: (Boolean) -> Unit) {
        val question = Question(origin, listOf(Access.NOTIFICATIONS), onAnswer = onAnswer)
        if (isOwnApp) answers[question.site to Access.NOTIFICATIONS] = true
        ask(question)
    }

    /** @return null if the user has yet to allow it, to the page or to Acode */
    fun answerForNotifications(origin: Uri, isOwnApp: Boolean): Boolean? {
        val answer = if (isOwnApp) true else answerOf(origin, Access.NOTIFICATIONS)
        return answer.takeIf { it == false || prompt.isGranted(Access.NOTIFICATIONS.permission) }
    }

    /** The page no longer waits for an answer. */
    fun cancel(request: PermissionRequest?) {
        val question = questions.find { it.request === request } ?: return
        question.isCancelled = true
        if (question === questions.first()) dialog?.cancel()
    }

    fun close() {
        questions.forEach { it.isCancelled = true }
        dialog?.cancel()
    }

    private fun ask(question: Question) {
        questions.add(question)
        if (questions.size == 1) askNext()
    }

    private fun askNext() {
        val question = questions.firstOrNull() ?: return
        val unanswered = question.accesses.filter { answerOf(question.origin, it) == null }
        when {
            question.isCancelled || !prompt.canAsk || question.accesses.any { answerOf(question.origin, it) == false } ->
                finish(question, false)
            unanswered.isEmpty() -> requestFromAndroid(question)
            else -> showDialog(question, unanswered)
        }
    }

    private fun answerOf(origin: Uri, access: Access): Boolean? =
        if (isTrusted(origin)) true else answers[siteOf(origin) to access]

    private fun showDialog(question: Question, accesses: List<Access>) {
        val message = if (accesses.size > 1) R.string.use_camera_and_microphone else accesses[0].message
        val answer = { allowed: Boolean ->
            dialog = null
            if (!question.isCancelled) accesses.forEach { answers[question.site to it] = allowed }
            askNext()
        }
        dialog = AlertDialog.Builder(activity)
            .setMessage(activity.getString(message, nameOf(question.origin)))
            .setPositiveButton(R.string.allow) { _, _ -> answer(true) }
            .setNegativeButton(R.string.dont_allow) { _, _ -> answer(false) }
            .setOnCancelListener { answer(false) }
            .show()
    }

    private fun requestFromAndroid(question: Question) {
        val wanted = question.accesses.map { it.permission }
        prompt.request(wanted) { finish(question, wanted.all(prompt::isGranted)) }
    }

    private fun finish(question: Question, allowed: Boolean) {
        questions.removeFirst()
        if (!question.isCancelled) question.onAnswer(allowed)
        askNext()
    }

    private class Question(
        val origin: Uri,
        val accesses: List<Access>,
        val request: PermissionRequest? = null,
        val onAnswer: (Boolean) -> Unit,
    ) {
        val site = siteOf(origin)
        var isCancelled = false
    }

    private enum class Access(
        val message: Int,
        val permission: String,
    ) {
        CAMERA(R.string.use_camera, permission.CAMERA),
        MICROPHONE(R.string.use_microphone, permission.RECORD_AUDIO),

        /** Google Play has to approve the use of the precise location. */
        LOCATION(R.string.use_location, permission.ACCESS_COARSE_LOCATION),
        NOTIFICATIONS(R.string.use_notifications, permission.POST_NOTIFICATIONS),
    }

    companion object {
        private val CAPTURES = mapOf(
            PermissionRequest.RESOURCE_VIDEO_CAPTURE to Access.CAMERA,
            PermissionRequest.RESOURCE_AUDIO_CAPTURE to Access.MICROPHONE,
        )

        private fun siteOf(origin: Uri): String = "${origin.scheme}://${origin.authority}"

        fun isCapture(resource: String): Boolean = resource in CAPTURES
    }
}
