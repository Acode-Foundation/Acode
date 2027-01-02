@file:Suppress("DEPRECATION")

package com.foxdebug.acode.bluetooth

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGatt.GATT_SUCCESS
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattCharacteristic.PROPERTY_NOTIFY
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.foxdebug.acode.pageapis.PageApiError
import java.util.UUID

/**
 * A connection to a device. Android drops a request that is made before the last
 * one is answered, so they wait for their turn.
 *
 * It uses the calls that Android 13 deprecated, as they work on every version.
 */
@SuppressLint("MissingPermission")
internal class GattConnection(
    private val onValue: (handle: Int, value: ByteArray) -> Unit,
    private val onDisconnected: () -> Unit,
) : BluetoothGattCallback() {
    private var gatt: BluetoothGatt? = null
    private var onConnected: ((Result<List<BluetoothGattService>>) -> Unit)? = null
    private val requests = ArrayDeque<Request>()
    private var characteristics = emptyList<BluetoothGattCharacteristic>()

    fun connect(
        context: Context,
        device: BluetoothDevice,
        onConnected: (Result<List<BluetoothGattService>>) -> Unit,
    ) {
        this.onConnected = onConnected
        gatt = device.connectGatt(
            context,
            false,
            this,
            BluetoothDevice.TRANSPORT_LE,
            BluetoothDevice.PHY_LE_1M_MASK,
            Handler(Looper.getMainLooper()),
        )
        if (gatt == null) close()
    }

    fun handleOf(characteristic: BluetoothGattCharacteristic): Int =
        characteristics.indexOf(characteristic)

    fun read(handle: Int, onAnswer: (Result<ByteArray>) -> Unit) {
        request(handle, { onAnswer(it.map { item -> item.value ?: ByteArray(0) }) }) { gatt, item ->
            gatt.readCharacteristic(item)
        }
    }

    fun write(handle: Int, value: ByteArray, withResponse: Boolean, onAnswer: (Result<Unit>) -> Unit) {
        request(handle, { onAnswer(it.map { }) }) { gatt, item ->
            item.writeType =
                if (withResponse) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            item.value = value
            gatt.writeCharacteristic(item)
        }
    }

    fun notify(handle: Int, enabled: Boolean, onAnswer: (Result<Unit>) -> Unit) {
        request(handle, { onAnswer(it.map { }) }) { gatt, item ->
            val descriptor = item.getDescriptor(NOTIFICATION_SETTINGS)
            descriptor?.value = when {
                !enabled -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                item.properties and PROPERTY_NOTIFY != 0 -> BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                else -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
            }
            gatt.setCharacteristicNotification(item, enabled) &&
                descriptor != null &&
                gatt.writeDescriptor(descriptor)
        }
    }

    /** Fails what is still waiting, and reports the end of a complete connection. */
    fun close() {
        gatt?.disconnect()
        gatt?.close()
        gatt = null
        val failure = Result.failure<Nothing>(disconnected())
        val connecting = onConnected
        onConnected = null
        if (connecting != null) return connecting(failure)
        val waiting = requests.toList()
        requests.clear()
        waiting.forEach { it.onAnswer(failure) }
        onDisconnected()
    }

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, state: Int) {
        if (this.gatt == null) return
        if (status != GATT_SUCCESS || state != BluetoothProfile.STATE_CONNECTED) return close()
        // Without it, a notification has room for only 20 bytes
        if (!gatt.requestMtu(MAX_MTU)) discoverServices()
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        if (onConnected != null) discoverServices()
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        val connected = onConnected ?: return
        if (status != GATT_SUCCESS) return close()
        onConnected = null
        characteristics = gatt.services.flatMap { it.characteristics }
        connected(Result.success(gatt.services))
    }

    @Deprecated("Deprecated in Java")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, item: BluetoothGattCharacteristic) {
        onValue(handleOf(item), item.value ?: return)
    }

    @Deprecated("Deprecated in Java")
    override fun onCharacteristicRead(gatt: BluetoothGatt, item: BluetoothGattCharacteristic, status: Int) =
        answer(status)

    override fun onCharacteristicWrite(gatt: BluetoothGatt, item: BluetoothGattCharacteristic, status: Int) =
        answer(status)

    override fun onDescriptorWrite(gatt: BluetoothGatt, item: BluetoothGattDescriptor, status: Int) =
        answer(status)

    private fun discoverServices() {
        if (gatt?.discoverServices() != true) close()
    }

    private fun request(
        handle: Int,
        onAnswer: (Result<BluetoothGattCharacteristic>) -> Unit,
        send: (BluetoothGatt, BluetoothGattCharacteristic) -> Boolean,
    ) {
        val item = characteristics.getOrNull(handle)
        if (gatt == null || item == null) return onAnswer(Result.failure(disconnected()))
        requests.add(Request(item, send, onAnswer))
        if (requests.size == 1) sendNext()
    }

    private fun sendNext() {
        val request = requests.firstOrNull() ?: return
        val connected = gatt ?: return
        if (!request.send(connected, request.item)) answer(BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED)
    }

    private fun answer(status: Int) {
        val request = requests.removeFirstOrNull() ?: return
        request.onAnswer(
            if (status == GATT_SUCCESS) Result.success(request.item)
            else Result.failure(createError(status)),
        )
        sendNext()
    }

    private fun createError(status: Int): PageApiError = when (status) {
        BluetoothGatt.GATT_REQUEST_NOT_SUPPORTED ->
            PageApiError("NotSupportedError", "The characteristic doesn't support this.")
        else -> PageApiError.network("The device refused the request ($status).")
    }

    private class Request(
        val item: BluetoothGattCharacteristic,
        val send: (BluetoothGatt, BluetoothGattCharacteristic) -> Boolean,
        val onAnswer: (Result<BluetoothGattCharacteristic>) -> Unit,
    )

    companion object {
        private const val MAX_MTU = 517
        fun disconnected() = PageApiError.network("The device disconnected.")

        private val NOTIFICATION_SETTINGS = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    }
}
