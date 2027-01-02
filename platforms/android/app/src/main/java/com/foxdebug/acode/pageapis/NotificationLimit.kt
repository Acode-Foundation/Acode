package com.foxdebug.acode.pageapis

import android.os.SystemClock

/** Keeps a page from filling the user's notifications, which all look like Acode's. */
internal class NotificationLimit {
    private val times = ArrayDeque<Long>()

    /** Counts a notification, or refuses it if the page has shown too many. */
    fun count() {
        val now = SystemClock.elapsedRealtime()
        while (times.isNotEmpty() && now - times.first() >= PERIOD) times.removeFirst()
        if (times.size >= MAX_COUNT)
            throw PageApiError("QuotaExceededError", "The page shows too many notifications.")
        times.add(now)
    }

    companion object {
        const val MAX_COUNT = 10
        const val PERIOD = 60_000L
    }
}
