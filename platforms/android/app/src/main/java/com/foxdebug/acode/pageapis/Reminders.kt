package com.foxdebug.acode.pageapis

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.edit
import com.foxdebug.acode.R
import org.json.JSONObject

/** @param owner The app or site that it belongs to, whose reminders have different IDs */
internal data class Reminder(
    val owner: String,
    val id: String,
    val title: String,
    val body: String,
    val at: Long,
    val link: String?,
) {
    val key: String get() = keyOf(owner, id)

    companion object {
        fun keyOf(owner: String, id: String): String = "$owner\n$id"
    }
}

/** Notifications that show at a later time. They are saved, as Android forgets alarms when it restarts. */
internal class Reminders(private val context: Context) {
    private val saved = context.getSharedPreferences("page_reminders", Context.MODE_PRIVATE)
    private val alarms = context.getSystemService(AlarmManager::class.java)
    private val notifications = context.getSystemService(NotificationManager::class.java)

    /** Without it, Android may show a reminder some minutes late. */
    val canBeExact: Boolean
        get() = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()

    fun schedule(reminder: Reminder) {
        if (reminder.key !in saved && saved.all.size >= MAX_COUNT)
            throw PageApiError("QuotaExceededError", "There are too many reminders in Acode.")
        // Android may end Acode right after the page hears that it is scheduled
        saved.edit(commit = true) { putString(reminder.key, toJson(reminder)) }
        setAlarm(reminder)
    }

    fun cancel(owner: String, id: String) = remove(Reminder.keyOf(owner, id))

    fun cancelAll(owner: String) = getAll(owner).forEach { remove(it.key) }

    fun getAll(owner: String): List<Reminder> = getAll().filter { it.owner == owner }

    /** Sets the alarms again. What should have shown while the phone was off shows now. */
    fun restore() = getAll().forEach(::setAlarm)

    fun showScheduled(key: String) {
        val reminder = saved.getString(key, null)?.let(::fromJson) ?: return
        saved.edit { remove(key) }
        show(reminder)
    }

    fun show(reminder: Reminder) {
        notifications.createNotificationChannel(
            NotificationChannel(
                CHANNEL, context.getString(R.string.reminders), NotificationManager.IMPORTANCE_HIGH),
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_page_notification)
            .setContentTitle(reminder.title)
            .setContentText(reminder.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(reminder.body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(createOpenIntent(reminder))
            .build()
        notifications.notify(reminder.key, NOTIFICATION_ID, notification)
    }

    private fun remove(key: String) {
        saved.edit { remove(key) }
        alarms.cancel(createAlarmIntent(key))
        notifications.cancel(key, NOTIFICATION_ID)
    }

    private fun setAlarm(reminder: Reminder) {
        val intent = createAlarmIntent(reminder.key)
        if (canBeExact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.at, intent)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, reminder.at, intent)
    }

    /** The data makes the alarms of two reminders different to Android. */
    private fun createAlarmIntent(key: String): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java)
            .setData(Uri.fromParts(ReminderReceiver.SCHEME, key, null))
        return PendingIntent.getBroadcast(context, 0, intent, PENDING_INTENT_FLAGS)
    }

    private fun createOpenIntent(reminder: Reminder): PendingIntent? {
        val intent = if (reminder.link != null) {
            Intent(Intent.ACTION_VIEW, Uri.parse(reminder.link), context, OpenReminderActivity::class.java)
                .putExtra(OpenReminderActivity.OWNER, reminder.owner)
        } else {
            // Resolves to whichever launcher icon alias is enabled.
            context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        }
        return PendingIntent.getActivity(context, 0, intent, PENDING_INTENT_FLAGS)
    }

    private fun getAll(): List<Reminder> = saved.all.values.map { fromJson(it as String) }

    private fun toJson(reminder: Reminder): String = JSONObject()
        .put("owner", reminder.owner).put("id", reminder.id).put("title", reminder.title)
        .put("body", reminder.body).put("at", reminder.at).putOpt("link", reminder.link)
        .toString()

    private fun fromJson(text: String): Reminder = JSONObject(text).run {
        Reminder(
            getString("owner"), getString("id"), getString("title"), getString("body"),
            getLong("at"), if (has("link")) getString("link") else null,
        )
    }

    companion object {
        private const val CHANNEL = "page_reminders"

        /** Android ends an app that sets more than 500 alarms. */
        const val MAX_COUNT = 400

        /** Differs from the terminal's notification */
        private const val NOTIFICATION_ID = 2
        private const val PENDING_INTENT_FLAGS =
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        /** Deletes the reminders of an app that is deleted. */
        @JvmStatic
        fun cancelAll(context: Context, owner: String) = Reminders(context).cancelAll(owner)
    }
}
