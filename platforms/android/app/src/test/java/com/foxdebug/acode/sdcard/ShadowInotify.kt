package com.foxdebug.acode.sdcard

import android.os.FileObserver
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.attribute.BasicFileAttributes

/**
 * Watches files the way Android does: a file has one watch per process, which belongs to
 * the observer that started last and ends when any of its observers stops. A later watch
 * of the file gets a new descriptor, so stopping an ended one does nothing.
 */
@Implements(FileObserver::class)
class ShadowInotify {
    @RealObject
    private lateinit var observer: FileObserver
    private lateinit var path: String
    private var descriptor: Int? = null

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
        if (descriptor != null || !File(path).exists()) return
        descriptor = descriptors.getOrPut(identify(File(path))) { nextDescriptor++ }
            .also { observers[it] = observer }
    }

    @Implementation
    protected fun stopWatching() {
        val stopped = descriptor ?: return
        descriptor = null
        descriptors.values.remove(stopped)
        observers.remove(stopped)?.onEvent(IGNORED, null)
    }

    companion object {
        private const val IGNORED = 0x8000
        private val descriptors = mutableMapOf<Any, Int>()
        private val observers = mutableMapOf<Int, FileObserver>()
        private var nextDescriptor = 1

        val watchCount: Int
            get() = observers.size

        fun reset() {
            descriptors.clear()
            observers.clear()
        }

        fun modify(file: File) {
            observers[descriptors[identify(file)]]?.onEvent(FileObserver.MODIFY, null)
        }

        /** Android reports a move from another thread, so the app may run [beforeEvent] first. */
        fun move(file: File, target: File, beforeEvent: () -> Unit = {}) {
            Files.move(file.toPath(), target.toPath())
            beforeEvent()
            observers[descriptors[identify(target)]]?.onEvent(FileObserver.MOVE_SELF, null)
        }

        fun delete(file: File) {
            val deleted = descriptors.remove(identify(file))
            Files.delete(file.toPath())
            observers.remove(deleted)?.onEvent(FileObserver.DELETE_SELF, null)
        }

        fun replace(file: File, replacement: File) {
            val replaced = descriptors.remove(identify(file))
            Files.move(replacement.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
            observers.remove(replaced)?.onEvent(FileObserver.DELETE_SELF, null)
        }

        private fun identify(file: File): Any =
            Files.readAttributes(file.toPath(), BasicFileAttributes::class.java).fileKey()
    }
}
