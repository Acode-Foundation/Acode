package com.foxdebug.acode.runtime

import android.Manifest
import android.app.NotificationManager
import android.content.pm.PackageManager
import com.foxdebug.acode.MainActivity
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class HostPermissionTest {
    @Test
    fun answersNotificationRequestsOnAndroidVersionsWithoutThatPermission() {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        try {
            Robolectric.buildActivity(MainActivity::class.java).use { controller ->
                val activity = controller.setup().get()
                val host = Host(activity)
                val service = RecordingService()
                shadowOf(activity.getSystemService(NotificationManager::class.java))
                    .setNotificationsEnabled(false)
                assertFalse(host.hasPermission(Manifest.permission.POST_NOTIFICATIONS))

                host.requestPermission(service, 7, Manifest.permission.POST_NOTIFICATIONS)

                val request = shadowOf(activity).lastRequestedPermission
                assertNotNull("The request never reached Android", request)
                assertArrayEquals(
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    request.requestedPermissions
                )
                host.onPermissionsResult(
                    request.requestCode,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    intArrayOf(PackageManager.PERMISSION_DENIED)
                )
                assertEquals(listOf(7), service.answeredCodes)
            }
        } finally {
            Thread.setDefaultUncaughtExceptionHandler(previous)
        }
    }

    private class RecordingService : Service() {
        val answeredCodes = mutableListOf<Int>()

        override fun onRequestPermissionResult(
            requestCode: Int,
            permissions: Array<String?>?,
            grants: IntArray?
        ) {
            answeredCodes.add(requestCode)
        }
    }
}
