package com.foxdebug.acode.sdcard

import android.os.FileObserver
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * Lets any number of listeners watch the same file. Android delivers a file's events
 * to only one [FileObserver] per process, so the listeners have to share it.
 */
class FileWatchers {
    private val watchedFiles = mutableMapOf<String, WatchedFile>()

    @Synchronized
    fun watch(file: File, id: String, listener: Callback) {
        unwatch(id)
        val path = file.canonicalPath
        val watchedFile = watchedFiles.getOrPut(path) { WatchedFile(path) }
        watchedFile.listeners[id] = listener
        watchedFile.restart()
    }

    @Synchronized
    fun unwatch(id: String) {
        val (path, watchedFile) =
            watchedFiles.entries.find { (_, watchedFile) -> watchedFile.listeners.containsKey(id) } ?: return
        watchedFile.listeners.remove(id)
        if (watchedFile.listeners.isNotEmpty()) return
        watchedFile.stopWatching()
        watchedFiles.remove(path)
    }

    @Synchronized
    fun clear() {
        watchedFiles.values.forEach(WatchedFile::stopWatching)
        watchedFiles.clear()
    }
}

private const val WATCHED_EVENTS =
    FileObserver.DELETE_SELF or FileObserver.MODIFY or FileObserver.MOVE_SELF

// The constructor that takes a File needs Android 10.
@Suppress("DEPRECATION")
private class WatchedFile(path: String) : FileObserver(path, WATCHED_EVENTS) {
    val listeners = ConcurrentHashMap<String, Callback>()

    /** Android watches the file itself, not its path, so a new file at the path needs a new watch. */
    fun restart() {
        stopWatching()
        startWatching()
    }

    override fun onEvent(event: Int, path: String?) {
        // Stopping a watch also sends an event.
        if (event and WATCHED_EVENTS == 0) return
        for (listener in listeners.values) {
            listener.sendPayload(Payload(Payload.Status.OK).apply { keepCallback = true })
        }
    }
}
