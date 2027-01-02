package com.foxdebug.acode.bluetooth

import org.json.JSONArray
import org.json.JSONObject

/** A device that a page looks for, which has everything that the filter names */
internal class DeviceFilter(
    private val services: List<String>,
    private val name: String?,
    private val namePrefix: String?,
) {
    fun matches(deviceName: String?, deviceServices: List<String>): Boolean =
        deviceServices.containsAll(services) &&
            (name == null || name == deviceName) &&
            (namePrefix == null || deviceName?.startsWith(namePrefix) == true)

    companion object {
        fun parse(filters: JSONArray): List<DeviceFilter> =
            List(filters.length()) { index ->
                val filter = filters.getJSONObject(index)
                val services = filter.optJSONArray("services") ?: JSONArray()
                DeviceFilter(
                    List(services.length(), services::getString),
                    filter.stringOrNull("name"),
                    filter.stringOrNull("namePrefix"),
                )
            }

        private fun JSONObject.stringOrNull(key: String): String? =
            if (has(key)) getString(key) else null
    }
}
