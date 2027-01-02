package com.foxdebug.acode.bluetooth

import android.Manifest.permission
import android.app.Activity
import android.app.Application
import android.bluetooth.BluetoothAdapter
import android.content.pm.PackageManager
import android.net.Uri
import com.foxdebug.acode.pageapis.FakePage
import com.foxdebug.acode.pageapis.PageRequest
import com.foxdebug.acode.runtime.webview.PagePermissions
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog
import org.robolectric.shadows.ShadowBluetoothAdapter

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class WebBluetoothTest {
    private val page = FakePage()
    private lateinit var activity: Activity
    private lateinit var permissions: PagePermissions
    private lateinit var bluetooth: WebBluetooth

    @Before
    fun openPage() {
        activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        shadowOf(activity.packageManager).setSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE, true)
        ShadowBluetoothAdapter.setIsBluetoothSupported(true)
        permissions = PagePermissions(activity)
        bluetooth = WebBluetooth(permissions)
        BluetoothAdapter.getDefaultAdapter().enable()
    }

    @Test
    fun theDevicesShowOnceAndroidAllowsIt() {
        requestDevice()
        allowBluetooth()
        assertNotNull(ShadowAlertDialog.getLatestAlertDialog())
    }

    @Test
    fun theDevicesDontShowOverTheNextPage() {
        requestDevice()
        bluetooth.close()
        allowBluetooth()
        assertNull(ShadowAlertDialog.getLatestAlertDialog())
        assertEquals("AbortError", page.answers.single().getJSONObject("error").getString("name"))
    }

    private fun requestDevice() = bluetooth.handle(
        "requestDevice",
        PageRequest(JSONObject("""{"id":1,"filters":[]}"""), Uri.parse("https://example.com"), page))

    private fun allowBluetooth() {
        shadowOf(activity.application).grantPermissions(permission.BLUETOOTH_SCAN, permission.BLUETOOTH_CONNECT)
        permissions.prompt.onResult(shadowOf(activity).lastRequestedPermission.requestCode)
    }
}
