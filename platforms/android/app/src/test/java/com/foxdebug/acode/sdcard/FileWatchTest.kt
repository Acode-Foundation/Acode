package com.foxdebug.acode.sdcard

import android.net.Uri
import com.foxdebug.acode.MainActivity
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import com.foxdebug.acode.runtime.ServiceName
import com.foxdebug.acode.runtime.webview.AppWebView
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import java.io.File
import java.nio.file.Files

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28, 29], shadows = [ShadowInotify::class])
class FileWatchTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
    private lateinit var controller: ActivityController<MainActivity>
    private lateinit var view: AppWebView
    private lateinit var sdcard: SDcard
    private lateinit var file: File

    @Before
    fun startApp() {
        ShadowInotify.reset()
        controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        view = controller.get().contentView.getChildAt(0) as AppWebView
        sdcard = view.bridge!!.getService(ServiceName.SD_CARD) as SDcard
        file = folder.newFile("key bindings #1.json")
    }

    @After
    fun stopApp() {
        controller.close()
        Thread.setDefaultUncaughtExceptionHandler(previousHandler)
    }

    @Test
    fun tellsEveryListenerAboutAChange() {
        val reload = watch("reload")
        val sync = watch("sync")

        ShadowInotify.modify(file)
        ShadowInotify.modify(file)

        assertEquals(listOf(OK, OK), reload.statuses)
        assertEquals(listOf(OK, OK), sync.statuses)
    }

    @Test
    fun keepsOtherListenersWhenOneStops() {
        val reload = watch("reload")
        val sync = watch("sync")

        unwatch("sync")
        ShadowInotify.modify(file)
        assertEquals(listOf(OK), reload.statuses)
        assertEquals(emptyList<Int>(), sync.statuses)

        unwatch("reload")
        assertEquals(0, ShadowInotify.watchCount)
        assertEquals(listOf(OK), reload.statuses)
    }

    @Test
    fun sharesTheWatchBetweenPathsOfOneFile() {
        val link = File(folder.root, "link.json")
        Files.createSymbolicLink(link.toPath(), file.toPath())
        val direct = watch("direct")
        val linked = watch("linked", link)

        ShadowInotify.modify(file)

        assertEquals(listOf(OK), direct.statuses)
        assertEquals(listOf(OK), linked.statuses)
    }

    @Test
    fun watchesTheFileThatReplacedAWatchedOne() {
        val first = watch("first")
        ShadowInotify.delete(file)
        file.createNewFile()
        val second = watch("second")

        ShadowInotify.modify(file)

        assertEquals(listOf(OK, OK), first.statuses)
        assertEquals(listOf(OK), second.statuses)
    }

    @Test
    fun keepsWatchingWhenAnotherFileIsRenamedOverIt() {
        val listener = watch("reload")
        ShadowInotify.replace(file, folder.newFile("saved.json"))
        assertEquals(listOf(OK), listener.statuses)

        assertKeepsReporting(file, listener)
    }

    @Test
    fun keepsWatchingAMovedFileWhenItsOldPathIsWatchedAgain() {
        val moved = File(folder.root, "moved.json")
        watch("before")
        ShadowInotify.move(file, moved)
        val movedListener = watch("moved", moved)
        file.createNewFile()
        val newListener = watch("new")

        ShadowInotify.modify(moved)
        assertEquals(listOf(OK), movedListener.statuses)
        assertEquals(emptyList<Int>(), newListener.statuses)

        ShadowInotify.modify(file)
        assertEquals(listOf(OK), movedListener.statuses)
        assertEquals(listOf(OK), newListener.statuses)
    }

    @Test
    fun keepsWatchingAMovedFileThatIsWatchedBeforeTheMoveIsReported() {
        val moved = File(folder.root, "moved.json")
        watch("before")
        lateinit var movedListener: Listener
        ShadowInotify.move(file, moved) { movedListener = watch("moved", moved) }

        assertKeepsReporting(moved, movedListener)
        file.createNewFile()
        watch("new")
        assertKeepsReporting(moved, movedListener)
    }

    @Test
    fun keepsWatchingAMovedFileThatIsWatchedWhileTheMoveIsReported() {
        val moved = File(folder.root, "moved.json")
        lateinit var movedListener: Listener
        watch("before", listener = Listener { movedListener = watch("moved", moved) })
        ShadowInotify.move(file, moved)

        assertKeepsReporting(moved, movedListener)
    }

    @Test
    fun ignoresAWatchRequestedByAClosedPage() {
        val listener = Listener()
        view.bridge!!.reset()
        watch("late", listener = listener)
        assertEquals(0, ShadowInotify.watchCount)
    }

    @Test
    fun keepsWatchingWhenAnOlderAppInstanceCloses() {
        val olderSdcard = SDcard()
        val older = watch("older", service = olderSdcard)
        val current = watch("current")

        olderSdcard.onDestroy()
        ShadowInotify.modify(file)

        assertEquals(emptyList<Int>(), older.statuses)
        assertEquals(listOf(OK), current.statuses)
    }

    @Test
    fun stopsWatchingWhenThePageReloads() {
        watch("reload")
        sdcard.onReset()
        assertEquals(0, ShadowInotify.watchCount)
    }

    @Test
    fun reportsAMissingFile() {
        val listener = watch("missing", File(folder.root, "missing.json"))
        assertEquals(listOf(Payload.Status.ERROR.ordinal), listener.statuses)
    }

    private fun assertKeepsReporting(target: File, listener: Listener) {
        val reported = listener.statuses.size
        ShadowInotify.modify(target)
        assertEquals(reported + 1, listener.statuses.size)
    }

    private fun watch(
        id: String,
        target: File = file,
        service: SDcard = sdcard,
        listener: Listener = Listener(),
    ): Listener {
        val args = JSONArray().put(Uri.fromFile(target).toString()).put(id)
        service.execute("watch file", args, listener)
        return listener
    }

    private fun unwatch(id: String) {
        sdcard.execute("unwatch file", JSONArray().put(id), Listener())
    }

    private inner class Listener(private val onChange: () -> Unit = {}) : Callback(1, view) {
        val statuses = mutableListOf<Int>()

        override fun sendPayload(payload: Payload) {
            if (isFinished) return
            statuses += payload.getStatus()
            super.sendPayload(payload)
            onChange()
        }
    }

    private companion object {
        val OK = Payload.Status.OK.ordinal
    }
}
