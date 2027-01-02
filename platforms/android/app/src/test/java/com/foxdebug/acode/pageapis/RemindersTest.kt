package com.foxdebug.acode.pageapis

import android.app.AlarmManager
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.foxdebug.acode.MainActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class RemindersTest {
    private lateinit var context: Context
    private lateinit var reminders: Reminders
    private val alarms get() = shadowOf(context.getSystemService(AlarmManager::class.java))
    private val shown get() = shadowOf(context.getSystemService(NotificationManager::class.java)).allNotifications

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
        reminders = Reminders(context)
    }

    @Test
    fun aReminderShowsOnceAndIsForgotten() {
        reminders.schedule(createReminder("water"))
        fire()
        assertEquals("Reminder water", shown.single().extras.getString("android.title"))
        assertTrue(reminders.getAll("app").isEmpty())
        fire()
        assertEquals(1, shown.size)
    }

    @Test
    fun theSameIdReplacesAndOthersStay() {
        reminders.schedule(createReminder("water"))
        reminders.schedule(createReminder("water", at = 2_000))
        reminders.schedule(createReminder("walk"))
        assertEquals(mapOf("water" to 2_000L, "walk" to 1_000L), reminders.getAll("app").associate { it.id to it.at })
        assertEquals(2, alarms.scheduledAlarms.size)
    }

    @Test
    fun appsDoNotReachEachOthersReminders() {
        reminders.schedule(createReminder("water"))
        reminders.schedule(createReminder("water", owner = "other"))
        reminders.cancel("other", "water")
        assertTrue(reminders.getAll("other").isEmpty())
        assertEquals(1, reminders.getAll("app").size)
        assertEquals(1, alarms.scheduledAlarms.size)
    }

    @Test
    fun aDeletedAppHasNoReminders() {
        reminders.schedule(createReminder("water"))
        reminders.schedule(createReminder("walk"))
        reminders.cancelAll("app")
        assertTrue(alarms.scheduledAlarms.isEmpty())
    }

    @Test
    fun remindersReturnAfterARestart() {
        reminders.schedule(createReminder("water"))
        val alarm = alarms.scheduledAlarms.single()
        context.getSystemService(AlarmManager::class.java).cancel(alarm.operation!!)
        assertTrue(alarms.scheduledAlarms.isEmpty())
        ReminderReceiver().onReceive(context, Intent(Intent.ACTION_BOOT_COMPLETED))
        assertEquals(1_000L, alarms.scheduledAlarms.single().triggerAtTime)
    }

    @Test
    fun tooManyRemindersAreRefusedRatherThanSaved() {
        repeat(Reminders.MAX_COUNT) { reminders.schedule(createReminder("$it")) }
        val error = assertThrows(PageApiError::class.java) { reminders.schedule(createReminder("more")) }
        assertEquals("QuotaExceededError", error.name)
        reminders.schedule(createReminder("0", at = 2_000))
        assertEquals(Reminders.MAX_COUNT, reminders.getAll("app").size)
    }

    @Test
    fun aTappedReminderOpensItsApp() {
        val intent = Intent(context, OpenReminderActivity::class.java)
            .setData(Uri.parse("acode://launcher/open/app/key"))
            .putExtra(OpenReminderActivity.OWNER, "app")
        val activity = Robolectric.buildActivity(OpenReminderActivity::class.java, intent).create().get()
        val opened = shadowOf(activity).nextStartedActivity
        assertEquals(MainActivity::class.java.name, opened.component?.className)
        assertEquals(intent.data, opened.data)
        assertTrue(activity.isFinishing)
    }

    private fun createReminder(id: String, owner: String = "app", at: Long = 1_000) =
        Reminder(owner, id, "Reminder $id", "", at, "acode://launcher/open/app/key")

    private fun fire() {
        val alarm = alarms.scheduledAlarms.firstOrNull() ?: return
        ReminderReceiver().onReceive(context, shadowOf(alarm.operation!!).savedIntent)
    }
}
