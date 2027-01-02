package com.foxdebug.acode.pageapis

import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class NotificationLimitTest {
    @Test
    fun aPageCanShowMoreOnlyAfterAWhile() {
        val limit = NotificationLimit()
        repeat(NotificationLimit.MAX_COUNT) { limit.count() }
        val error = assertThrows(PageApiError::class.java) { limit.count() }
        assertEquals("QuotaExceededError", error.name)
        ShadowSystemClock.advanceBy(Duration.ofMillis(NotificationLimit.PERIOD))
        limit.count()
    }
}
