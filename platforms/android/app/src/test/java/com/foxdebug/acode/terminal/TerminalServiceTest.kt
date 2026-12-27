package com.foxdebug.acode.terminal

import android.app.Notification
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.Messenger
import java.io.File
import java.time.Duration
import java.util.function.Consumer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowPowerManager

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class TerminalServiceTest {
    private val controller = Robolectric.buildService(TerminalService::class.java).create()
    private val service = controller.get().apply { applicationInfo.nativeLibraryDir = filesDir.path }

    @After
    fun reset() {
        TerminalService.keepRunning = true
        TerminalService.held = false
        TerminalService.onStop = null
        TerminalService.sessionTitle = ""
        TerminalService.sessionSummary = ""
        controller.destroy()
    }

    @Test
    fun staysOutOfTheForegroundUntilSomethingRuns() {
        assertNull(notification())
        startProcess()
        assertNotNull(notification())
    }

    @Test
    fun showsTheSessionsAndOpensTheApp() {
        startProcess()
        TerminalService.sessionTitle = "Terminals running: 2"
        TerminalService.sessionSummary = "npm run dev, bash"
        send(TerminalService.MSG_REFRESH)

        val shown = notification()!!
        assertEquals("Terminals running: 2", shown.extras.getString(Notification.EXTRA_TITLE))
        assertEquals("npm run dev, bash", shown.extras.getString(Notification.EXTRA_TEXT))
        assertTrue(shown.flags and Notification.FLAG_ONGOING_EVENT != 0)
        assertTrue(shown.extras.getBoolean("android.requestPromotedOngoing"))
        assertEquals(2, shown.actions.size)
    }

    @Test
    fun turningTheSettingOffLeavesTheForeground() {
        startProcess()
        TerminalService.keepRunning = false
        send(TerminalService.MSG_REFRESH)
        assertTrue(shadowOf(service).isForegroundStopped)
    }

    @Test
    fun leavesTheForegroundShortlyAfterTheLastProcessEnds() {
        startProcess("exit 0")
        val deadline = System.currentTimeMillis() + 10_000
        while (!shadowOf(service).isForegroundStopped && System.currentTimeMillis() < deadline) {
            Thread.sleep(50)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(6))
        }
        assertTrue(shadowOf(service).isForegroundStopped)
    }

    @Test
    fun aHoldNeedsNoProcessAndIgnoresTheTerminalSetting() {
        TerminalService.keepRunning = false
        TerminalService.held = true
        send(TerminalService.MSG_REFRESH)
        assertNotNull(notification())
        TerminalService.held = false
        send(TerminalService.MSG_REFRESH)
        assertTrue(shadowOf(service).isForegroundStopped)
    }

    @Test
    fun exitEndsAHoldAndReportsIt() {
        val reports = mutableListOf<String>()
        TerminalService.onStop = Consumer(reports::add)
        TerminalService.held = true
        send(TerminalService.MSG_REFRESH)
        service.onStartCommand(Intent().setAction(TerminalService.ACTION_EXIT_SERVICE), 0, 1)
        assertEquals(listOf("suspend", "exit"), reports)
        assertFalse(TerminalService.held)
        assertTrue(shadowOf(service).isForegroundStopped)
    }

    @Test
    fun exitStopsTheProcessesAndTheService() {
        startProcess()
        service.onStartCommand(Intent().setAction(TerminalService.ACTION_EXIT_SERVICE), 0, 1)
        assertTrue(shadowOf(service).isForegroundStopped)
        assertTrue(shadowOf(service).isStoppedBySelf)
    }

    @Test
    fun exitStopsCommandsAndStaysOutOfTheForeground() {
        startProcess()
        send(TerminalService.MSG_EXEC, "cmd" to "sleep 30", "alpine" to "false", id = "command")
        service.onStartCommand(Intent().setAction(TerminalService.ACTION_EXIT_SERVICE), 0, 1)
        send(TerminalService.MSG_REFRESH)
        assertFalse("Work that is still ending must not bring the notification back", TerminalService.inForeground)
    }

    @Test
    fun exitStopsACommandThatIsStillStarting() {
        val output = File(service.filesDir, "output")
        send(TerminalService.MSG_EXEC, "cmd" to "sleep 1; echo ran > '$output'", "alpine" to "false")
        service.onStartCommand(Intent().setAction(TerminalService.ACTION_EXIT_SERVICE), 0, 1)
        waitUntil(2_500) { output.exists() }
        assertFalse(output.exists())
    }

    @Test
    fun stoppingTheProcessesKeepsAHold() {
        startProcess()
        TerminalService.held = true
        send(TerminalService.MSG_STOP_PROCESSES)
        send(TerminalService.MSG_REFRESH)
        assertTrue(TerminalService.inForeground)
    }

    @Test
    fun aRefusedForegroundIsReportedAndTriedAgain() {
        val reports = mutableListOf<String>()
        TerminalService.onStop = Consumer(reports::add)
        TerminalService.held = true
        shadowOf(service).setThrowInStartForeground(IllegalStateException("refused"))
        send(TerminalService.MSG_REFRESH)
        assertEquals(listOf("suspend"), reports)
        assertFalse(TerminalService.inForeground)
        shadowOf(service).setThrowInStartForeground(null)
        send(TerminalService.MSG_REFRESH)
        assertTrue(TerminalService.inForeground)
    }

    @Test
    fun leavingTheForegroundIsReportedOnce() {
        val reports = mutableListOf<String>()
        TerminalService.onStop = Consumer(reports::add)
        TerminalService.held = true
        send(TerminalService.MSG_REFRESH)
        TerminalService.held = false
        TerminalService.keepRunning = false
        send(TerminalService.MSG_REFRESH)
        send(TerminalService.MSG_REFRESH)
        assertEquals(listOf("suspend"), reports)
    }

    @Test
    fun inputSentWhileTheProcessStartsIsDeliveredInOrder() {
        val output = File(service.filesDir, "output")
        startProcess("read first; read second; echo \"\$first \$second\" > '$output'")
        send(TerminalService.MSG_WRITE_TO_PROCESS, "input" to "one")
        send(TerminalService.MSG_WRITE_TO_PROCESS, "input" to "two")
        assertTrue("The process never got its input", waitUntil { output.exists() && output.readText() == "one two\n" })
    }

    @Test
    fun aProcessStoppedWhileStartingDoesNotKeepRunning() {
        val output = File(service.filesDir, "output")
        startProcess("sleep 1; echo ran > '$output'")
        send(TerminalService.MSG_STOP_PROCESS)
        waitUntil(2_500) { output.exists() }
        assertFalse(output.exists())
    }

    @Test
    fun aDestroyedServiceLeavesTheNextOneAlone() {
        val old = Robolectric.buildService(TerminalService::class.java).create()
        old.get().applicationInfo.nativeLibraryDir = service.filesDir.path
        send(TerminalService.MSG_START_PROCESS, "cmd" to "sleep 30", "alpine" to "false", to = old.get())
        Thread.sleep(300)
        startProcess()
        old.destroy()
        TerminalService.inForeground = true
        val reports = mutableListOf<String>()
        TerminalService.onStop = Consumer(reports::add)
        Thread.sleep(300)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(6))
        assertEquals(emptyList<String>(), reports)
        assertTrue(TerminalService.inForeground)
    }

    @Test
    fun wakeLockEndsWithTheWork() {
        startProcess()
        service.onStartCommand(Intent().setAction(TerminalService.ACTION_TOGGLE_WAKE_LOCK), 0, 1)
        val lock = ShadowPowerManager.getLatestWakeLock()
        assertTrue(lock.isHeld)
        TerminalService.keepRunning = false
        send(TerminalService.MSG_REFRESH)
        assertFalse(lock.isHeld)
    }

    private fun notification(): Notification? = shadowOf(service).lastForegroundNotification

    private fun waitUntil(timeout: Long = 10_000, condition: () -> Boolean): Boolean {
        val deadline = System.currentTimeMillis() + timeout
        while (!condition() && System.currentTimeMillis() < deadline) {
            Thread.sleep(50)
            shadowOf(Looper.getMainLooper()).idle()
        }
        return condition()
    }

    private fun startProcess(command: String = "sleep 30") =
        send(TerminalService.MSG_START_PROCESS, "cmd" to command, "alpine" to "false")

    private fun send(what: Int, vararg values: Pair<String, String>, id: String = "process", to: TerminalService = service) {
        val message = Message.obtain(null, what)
        message.replyTo = Messenger(Handler(Looper.getMainLooper()))
        message.data = Bundle().apply {
            putString("id", id)
            values.forEach { (key, value) -> putString(key, value) }
        }
        Messenger(to.onBind(Intent())).send(message)
        shadowOf(Looper.getMainLooper()).idle()
    }
}
