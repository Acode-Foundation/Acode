package com.foxdebug.acode.pageapis

import android.content.Context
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
 * user, and the phone's other apps stay on their network.
 */
@RequiresApi(29)
internal class WifiApi(context: Context) : PageApi {
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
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

        override fun onAvailable(network: Network) {
            if (connection !== this) return
            // Sends what the page requests through this network
            connectivity.bindProcessToNetwork(network)
            unanswered?.reply()
            unanswered = null
        }

        override fun onUnavailable() =
            end(PageApiError.network("The phone didn't join the network."))

        override fun onLost(network: Network) = end(PageApiError.network("The network is gone."))

        fun end(reason: PageApiError) {
            if (connection !== this) return
            connection = null
            connectivity.bindProcessToNetwork(null)
            connectivity.unregisterNetworkCallback(this)
            unanswered?.reject(reason)
            unanswered = null
        }
    }
}
