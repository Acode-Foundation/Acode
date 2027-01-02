package com.foxdebug.acode.bluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.le.BluetoothLeScanner
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Base64
import androidx.annotation.RequiresApi
import com.foxdebug.acode.pageapis.PageApi
import com.foxdebug.acode.pageapis.PageApiError
import com.foxdebug.acode.pageapis.PageRequest
import com.foxdebug.acode.runtime.webview.PagePermissions
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * The native side of `navigator.bluetooth`. A page reaches only the devices that the
 * user chose for it.
 */
@RequiresApi(31)
@SuppressLint("MissingPermission")
internal class WebBluetooth(private val permissions: PagePermissions) : PageApi {
    private val activity = permissions.activity
    private val adapter: BluetoothAdapter? =
        activity.getSystemService(BluetoothManager::class.java)?.adapter
            ?.takeIf { activity.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) }
    private val devices = mutableMapOf<String, BluetoothDevice>()
    private val connections = mutableMapOf<String, GattConnection>()
    private var chooser: DeviceChooser? = null

    /** Counts the pages, so that an answer for an earlier one doesn't show the devices to the next */
    private var pageCount = 0

    override fun handle(action: String, request: PageRequest) {
        when (action) {
            "availability" -> request.reply(adapter != null)
            "requestDevice" -> requestDevice(request)
            "connect" -> connect(request.params.getString("device"), request)
            "disconnect" -> {
                connections.remove(request.params.getString("device"))?.close()
                request.reply()
            }
            else -> access(action, request)
        }
    }

    override fun close() {
        pageCount++
        chooser?.cancel()
        connections.values.toList().forEach { it.close() }
        connections.clear()
        devices.clear()
    }

    private fun requestDevice(request: PageRequest) {
        val bluetooth = adapter
            ?: return request.reject(PageApiError.notFound("This device has no Bluetooth."))
        val filters = DeviceFilter.parse(request.params.getJSONArray("filters"))
        val page = pageCount
        permissions.prompt.request(PERMISSIONS) {
            if (page != pageCount) return@request request.reject(PageApiError("AbortError", "The page is gone."))
            val scanner = findScanner(bluetooth).getOrElse { return@request request.settle(Result.failure(it)) }
            chooser?.cancel()
            val shown = DeviceChooser(activity, scanner, filters) { choice ->
                chooser = null
                request.settle(choice.map(::remember))
            }
            chooser = shown
            shown.show(permissions.nameOf(request.origin))
        }
    }

    private fun findScanner(bluetooth: BluetoothAdapter): Result<BluetoothLeScanner> {
        if (!permissions.prompt.canAsk || !PERMISSIONS.all(permissions.prompt::isGranted))
            return Result.failure(PageApiError.notAllowed("Acode isn't allowed to use Bluetooth."))
        // There is no scanner while Bluetooth is off
        val scanner = bluetooth.bluetoothLeScanner
        if (scanner != null) return Result.success(scanner)
        activity.startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE))
        return Result.failure(PageApiError.notFound("Bluetooth is off. Turn it on and try again."))
    }

    /** Pages get an ID of their own instead of the address, which identifies the device everywhere. */
    private fun remember(choice: FoundDevice): JSONObject {
        val known = devices.entries.find { it.value == choice.device }?.key
        val id = known ?: UUID.randomUUID().toString().also { devices[it] = choice.device }
        return JSONObject().put("id", id).putOpt("name", choice.name)
    }

    private fun connect(id: String, request: PageRequest) {
        val device = devices[id]
            ?: return request.reject(PageApiError.notFound("The user hasn't chosen this device."))
        connections.remove(id)?.close()
        lateinit var connection: GattConnection
        connection = GattConnection(
            onValue = { handle, value ->
                request.sendEvent(createEvent("value", id)
                    .put("characteristic", handle).put("value", encode(value)))
            },
            onDisconnected = {
                connections.remove(id, connection)
                request.sendEvent(createEvent("disconnected", id))
            },
        )
        connections[id] = connection
        connection.connect(activity, device) { result ->
            if (result.isFailure) connections.remove(id, connection)
            request.settle(result.map { services -> JSONArray(services.map { describe(it, connection) }) })
        }
    }

    private fun access(action: String, request: PageRequest) {
        val params = request.params
        val connection = connections[params.getString("device")]
            ?: return request.reject(GattConnection.disconnected())
        val handle = params.getInt("characteristic")
        val onDone = { result: Result<Unit> -> request.settle(result.map { true }) }
        when (action) {
            "read" -> connection.read(handle) { request.settle(it.map(::encode)) }
            "write" -> connection.write(
                handle,
                Base64.decode(params.getString("value"), Base64.DEFAULT),
                params.getBoolean("withResponse"),
                onDone,
            )
            "notify" -> connection.notify(handle, params.getBoolean("enabled"), onDone)
        }
    }

    private fun describe(service: BluetoothGattService, connection: GattConnection): JSONObject {
        val characteristics = service.characteristics.map {
            JSONObject().put("uuid", it.uuid.toString())
                .put("handle", connection.handleOf(it))
                .put("properties", it.properties)
        }
        return JSONObject().put("uuid", service.uuid.toString())
            .put("isPrimary", service.type == BluetoothGattService.SERVICE_TYPE_PRIMARY)
            .put("characteristics", JSONArray(characteristics))
    }

    private fun createEvent(name: String, device: String): JSONObject =
        JSONObject().put("event", name).put("device", device)

    private fun encode(value: ByteArray): String = Base64.encodeToString(value, Base64.NO_WRAP)

    companion object {
        private val PERMISSIONS =
            listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
    }
}
