package com.foxdebug.acode.pageapis

import android.app.Activity
import android.app.Application
import android.net.ConnectivityManager
import android.net.Uri
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetwork

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class WifiApiTest {
    private val screen = Robolectric.buildActivity(Activity::class.java).setup()
    private val connectivity = screen.get().getSystemService(ConnectivityManager::class.java)
    private val page = FakePage()
    private val network = ShadowNetwork.newInstance(7)

    @Test
    fun acodeUsesTheNetworkOnlyWhileThePageIsOnScreen() {
        val wifi = WifiApi(screen.get())
        val params = JSONObject().put("id", 1).put("ssid", "Device")
        wifi.handle("connect", PageRequest(params, Uri.parse("https://example.com"), page))
        shadowOf(connectivity).networkCallbacks.single().onAvailable(network)
        assertEquals(true, page.answers.single().get("result"))
        assertEquals(network, connectivity.boundNetworkForProcess)

        screen.pause().stop()
        assertNull(connectivity.boundNetworkForProcess)
        screen.start().resume()
        assertEquals(network, connectivity.boundNetworkForProcess)

        wifi.close()
        assertNull(connectivity.boundNetworkForProcess)
        screen.pause().stop().start()
        assertNull(connectivity.boundNetworkForProcess)
    }
}
