package com.foxdebug.acode.pageapis

import android.app.Activity
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi

/**
 * Joins the Wi-Fi network of a nearby device while a page uses it. Android asks the
 * user, and the phone's other apps stay on their network. So does Acode while the page isn't
 * on screen, as the user doesn't expect a server that they open then to be reached through it.
 */
@RequiresApi(29)
internal class WifiApi(private val activity: Activity) : PageApi {
    private val connectivity = activity.getSystemService(ConnectivityManager::class.java)
    private var connection: Connection? = null

    override fun handle(action: String, request: PageRequest) {
        close()
        if (action == "connect") connect(request) else request.reply()
    }

    override fun close() {
        connection?.end(PageApiError("AbortError", "The page left the network."))
    }

    private fun connect(request: PageRequest) {
        val specifier = WifiNetworkSpecifier.Builder().setSsid(request.params.getString("ssid"))
        val password = request.params.optString("password")
        try {
            if (password.isNotEmpty()) specifier.setWpa2Passphrase(password)
        } catch (error: IllegalArgumentException) {
            return request.reject(PageApiError("SyntaxError", error.message.orEmpty()))
        }
        val network = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            // Such a network seldom has internet access
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(specifier.build())
            .build()
        val callback = Connection(request)
        connectivity.requestNetwork(network, callback, Handler(Looper.getMainLooper()))
        connection = callback
    }

    private inner class Connection(request: PageRequest) : ConnectivityManager.NetworkCallback() {
        private var unanswered: PageRequest? = request
        private var joined: Network? = null
        private val screen = ScreenWatcher(activity, ::useNetwork)

        override fun onAvailable(network: Network) {
            if (connection !== this) return
            joined = network
            useNetwork()
            unanswered?.reply()
            unanswered = null
        }

        override fun onUnavailable() =
            end(PageApiError.network("The phone didn't join the network."))

        override fun onLost(network: Network) = end(PageApiError.network("The network is gone."))

        fun end(reason: PageApiError) {
            if (connection !== this) return
            connection = null
            screen.stop()
            connectivity.bindProcessToNetwork(null)
            connectivity.unregisterNetworkCallback(this)
            unanswered?.reject(reason)
            unanswered = null
        }

        /** Android can't do this for one page, only for all that Acode sends. */
        private fun useNetwork() {
            connectivity.bindProcessToNetwork(joined.takeIf { screen.isVisible })
        }
    }
}
