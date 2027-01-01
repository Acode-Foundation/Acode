package com.foxdebug.acode.runtime

import android.app.Application
import android.content.Intent
import android.os.Bundle
import com.foxdebug.acode.MainActivity
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class RepeatedIntentTest {
    @Test
    fun tellsAnIntentThatAndroidRepeatsFromANewOne() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        try {
            Robolectric.buildActivity(MainActivity::class.java).create().use {
                assertFalse(it.get().isIntentRepeated)
            }
            // Android passes the saved state after it ended the app in the background
            Robolectric.buildActivity(MainActivity::class.java).create(Bundle()).use {
                assertTrue(it.get().isIntentRepeated)
                it.newIntent(Intent(Intent.ACTION_VIEW))
                assertFalse(it.get().isIntentRepeated)
            }
        } finally {
            Thread.setDefaultUncaughtExceptionHandler(previousHandler)
        }
    }
}
