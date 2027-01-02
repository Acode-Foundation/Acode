package com.foxdebug.acode.pageapis

import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.annotation.RequiresApi
import androidx.core.content.edit
import com.foxdebug.acode.R
import com.foxdebug.acode.runtime.webview.PagePermissions
import org.json.JSONArray
import org.json.JSONObject

internal class NotificationApi(
    private val permissions: PagePermissions,
    private val owner: PageOwner?,
) : PageApi {
    private val activity = permissions.activity
    private val reminders = Reminders(activity.applicationContext)
    private val limit = NotificationLimit()

    override fun handle(action: String, request: PageRequest) {
        // The app's page can lead to websites, which are on their own again
        val app = owner?.takeIf { request.origin.host == APP_HOST }
        val ownerId = app?.id ?: request.origin.toString()
        when (action) {
            "permission" -> request.reply(
                when (permissions.answerForNotifications(request.origin, app != null)) {
                    true -> "granted"
                    false -> "denied"
                    null -> "default"
                },
            )
            "requestPermission" -> permissions.askForNotifications(request.origin, app != null) { allowed ->
                request.reply(if (allowed) "granted" else "denied")
            }
            "show" -> ifAllowed(request, app) {
                limit.count()
                reminders.show(createReminder(ownerId, app, request))
            }
            "schedule" -> ifAllowed(request, app) {
                val reminder = createReminder(ownerId, app, request)
                // Otherwise, pages could use reminders to show as many as they like
                if (reminder.at - System.currentTimeMillis() < NotificationLimit.PERIOD) limit.count()
                reminders.schedule(reminder)
                if (!reminders.canBeExact) offerExactTime()
            }
            "cancel" -> {
                reminders.cancel(ownerId, request.params.getString("reminder"))
                request.reply()
            }
            "getAll" -> request.reply(JSONArray(reminders.getAll(ownerId).map(::describe)))
        }
    }

    private fun ifAllowed(request: PageRequest, app: PageOwner?, action: () -> Unit) {
        if (permissions.answerForNotifications(request.origin, app != null) != true)
            return request.reject(PageApiError.notAllowed("The user hasn't allowed notifications."))
        action()
        request.reply()
    }

    private fun createReminder(ownerId: String, app: PageOwner?, request: PageRequest): Reminder =
        request.params.run {
            Reminder(
                ownerId, getString("reminder"), getString("title"), optString("body"),
                optLong("at"), app?.link,
            )
        }

    private fun describe(reminder: Reminder): JSONObject = JSONObject()
        .put("id", reminder.id).put("title", reminder.title)
        .put("body", reminder.body).put("at", reminder.at)

    /** Asks only once ever, as reminders work without it too. */
    @RequiresApi(31)
    private fun offerExactTime() {
        val answers = activity.getPreferences(Context.MODE_PRIVATE)
        if (!permissions.prompt.canAsk || answers.getBoolean(EXACT_TIME_OFFERED, false)) return
        answers.edit { putBoolean(EXACT_TIME_OFFERED, true) }
        AlertDialog.Builder(activity)
            .setMessage(R.string.exact_reminders)
            .setPositiveButton(R.string.open_settings) { _, _ ->
                activity.startActivity(
                    Intent(
                        Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.fromParts("package", activity.packageName, null),
                    ),
                )
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    companion object {
        /** The address that Acode serves the user's apps on */
        private const val APP_HOST = "127.0.0.1"
        private const val EXACT_TIME_OFFERED = "exactRemindersOffered"
    }
}
