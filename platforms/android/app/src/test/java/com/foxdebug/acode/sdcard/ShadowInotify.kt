package com.foxdebug.acode.sdcard

import android.os.FileObserver
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import java.io.File

/**
 * Watches files the way Android does: a file has one watch per process, which belongs to
 * the observer that started last and ends when any of its observers stops.
 */
@Implements(FileObserver::class)
class ShadowInotify {
    @RealObject
    private lateinit var observer: FileObserver
    private lateinit var path: String
    private var watchedFile: String? = null

    @Implementation
    protected fun __constructor__(path: String, mask: Int) {
        this.path = path
    }

    @Implementation(minSdk = 29)
    protected fun __constructor__(file: File, mask: Int) {
        path = file.absolutePath
    }

    @Implementation
    protected fun startWatching() {
        if (watchedFile != null || !File(path).exists()) return
        watchedFile = identify(File(path)).also { observers[it] = observer }
    }

    @Implementation
    protected fun stopWatching() {
        val stoppedFile = watchedFile ?: return
        watchedFile = null
        observers.remove(stoppedFile)?.onEvent(IGNORED, null)
    }

    companion object {
        private const val IGNORED = 0x8000
        private val observers = mutableMapOf<String, FileObserver>()

        val watchCount: Int
            get() = observers.size

        fun reset() = observers.clear()

        fun send(file: File, event: Int) {
            val watchedFile = identify(file)
            observers[watchedFile]?.onEvent(event, null)
            if (event == FileObserver.DELETE_SELF) observers.remove(watchedFile)
        }

        private fun identify(file: File): String = file.canonicalPath
    }
}
