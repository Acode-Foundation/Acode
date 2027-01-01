package com.foxdebug.acode.sdcard

import android.os.FileObserver
import com.foxdebug.acode.runtime.Callback
import com.foxdebug.acode.runtime.Payload
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Lets any number of listeners watch the same file. Android delivers a file's events
 * to only one [FileObserver] per process, so all instances share their observers.
 */
class FileWatchers {
    private val watches = mutableMapOf<String, Watch>()

    fun watch(file: File, id: String, listener: Callback) {
        val path = file.canonicalPath
        synchronized(watchedFiles) {
            unwatch(id)
            // The page may have closed since, and nothing would stop its watch anymore.
            if (!listener.isPageOpen) return
            val watchedFile = watchedFiles.getOrPut(path) { WatchedFile(path) }
            watches[id] = Watch(watchedFile, listener)
            watchedFile.listeners.add(listener)
            watchedFile.refresh()
        }
    }

    fun unwatch(id: String) {
        synchronized(watchedFiles) {
            val (watchedFile, listener) = watches.remove(id) ?: return
            watchedFile.listeners.remove(listener)
            if (watchedFile.listeners.isNotEmpty()) return
            watchedFile.refresh()
            watchedFiles.remove(watchedFile.path)
        }
    }

    /** Stops this instance's watches only: a closing app can overlap with a new one. */
    fun clear() {
        synchronized(watchedFiles) { watches.keys.toList().forEach(::unwatch) }
    }
}

/** The files watched in this process, by path. It is also the lock for their observers. */
private val watchedFiles = mutableMapOf<String, WatchedFile>()

private data class Watch(val watchedFile: WatchedFile, val listener: Callback)

private const val WATCHED_EVENTS =
    FileObserver.DELETE_SELF or FileObserver.MODIFY or FileObserver.MOVE_SELF

// The constructor that takes a File needs Android 10.
@Suppress("DEPRECATION")
private class WatchedFile(val path: String) : FileObserver(path, WATCHED_EVENTS) {
    val listeners = CopyOnWriteArraySet<Callback>()

    /** Android watches the file itself, not its path, so a new file at the path needs a new watch. */
    fun refresh() {
        stopWatching()
        if (listeners.isNotEmpty()) startWatching()
    }

    override fun onEvent(event: Int, path: String?) {
        // Stopping a watch also sends an event.
        if (event and WATCHED_EVENTS == 0) return
        for (listener in listeners) {
            listener.sendPayload(Payload(Payload.Status.OK).apply { keepCallback = true })
        }
        if (event and MOVE_SELF != 0) releaseMovedFile()
        // Many tools save by renaming a new file over the old one.
        if (event and DELETE_SELF != 0) synchronized(watchedFiles) { refresh() }
    }

    /**
     * The file's new path may already be watched, by an observer that has the same watch
     * and loses it here. Which one that is isn't known, so all start again.
     */
    private fun releaseMovedFile() {
        synchronized(watchedFiles) { watchedFiles.values.forEach(WatchedFile::refresh) }
    }
}
