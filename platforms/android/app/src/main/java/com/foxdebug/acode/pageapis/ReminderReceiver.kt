package com.foxdebug.acode.pageapis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Shows a reminder when it is time, and sets the alarms again when Android has dropped them. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val reminders = Reminders(context)
        val data = intent.data
        if (data?.scheme == SCHEME) reminders.showScheduled(data.schemeSpecificPart)
        else reminders.restore()
    }

    companion object {
        const val SCHEME = "reminder"
    }
}
