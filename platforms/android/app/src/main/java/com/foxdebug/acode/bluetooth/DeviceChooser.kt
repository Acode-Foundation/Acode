package com.foxdebug.acode.bluetooth

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.bluetooth.BluetoothDevice
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.util.Log
import android.widget.ArrayAdapter
import com.foxdebug.acode.R
import com.foxdebug.acode.pageapis.PageApiError

internal class FoundDevice(val device: BluetoothDevice, val name: String?)

/** Shows the nearby devices that a page looks for, and lets the user choose one. */
@SuppressLint("MissingPermission")
internal class DeviceChooser(
    private val activity: Activity,
    private val scanner: BluetoothLeScanner,
    private val filters: List<DeviceFilter>,
    private val onChoice: (Result<FoundDevice>) -> Unit,
) : ScanCallback() {
    private val found = mutableListOf<FoundDevice>()
    private val rows = Rows()
    private var dialog: AlertDialog? = null

    fun show(siteName: String) {
        dialog = AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.choose_bluetooth_device, siteName))
            .setAdapter(rows) { _, index -> finish(Result.success(found[index])) }
            .setNegativeButton(android.R.string.cancel) { _, _ -> cancel() }
            .setOnCancelListener { cancel() }
            .show()
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        try {
            scanner.startScan(null, settings, this)
        } catch (error: IllegalStateException) {
            Log.w(TAG, "Bluetooth was turned off", error)
            finish(Result.failure(PageApiError.notFound("Bluetooth is off.")))
        }
    }

    fun cancel() {
        finish(Result.failure(PageApiError.notFound("The user chose no device.")))
    }

    override fun onScanResult(callbackType: Int, result: ScanResult) {
        val name = result.scanRecord?.deviceName ?: result.device.name
        val services = result.scanRecord?.serviceUuids.orEmpty().map { it.toString() }
        if (filters.isNotEmpty() && filters.none { it.matches(name, services) }) return
        val index = found.indexOfFirst { it.device == result.device }
        when {
            index < 0 -> found.add(FoundDevice(result.device, name))
            found[index].name == name || name == null -> return
            else -> found[index] = FoundDevice(result.device, name)
        }
        rows.notifyDataSetChanged()
    }

    override fun onScanFailed(errorCode: Int) {
        finish(Result.failure(PageApiError.notFound("Searching for devices failed ($errorCode).")))
    }

    private fun finish(choice: Result<FoundDevice>) {
        val shown = dialog ?: return
        dialog = null
        shown.dismiss()
        try {
            scanner.stopScan(this)
        } catch (error: IllegalStateException) {
            Log.w(TAG, "Bluetooth was turned off, which ended the scan", error)
        }
        onChoice(choice)
    }

    /** The devices, and below them that the search goes on */
    private inner class Rows : ArrayAdapter<String>(activity, android.R.layout.simple_list_item_1) {
        override fun getCount(): Int = found.size + 1

        override fun getItem(position: Int): String {
            val item = found.getOrNull(position)
                ?: return activity.getString(R.string.searching_bluetooth_devices)
            return item.name ?: item.device.address
        }

        override fun areAllItemsEnabled(): Boolean = false

        override fun isEnabled(position: Int): Boolean = position < found.size
    }

    companion object {
        private const val TAG = "DeviceChooser"
    }
}
