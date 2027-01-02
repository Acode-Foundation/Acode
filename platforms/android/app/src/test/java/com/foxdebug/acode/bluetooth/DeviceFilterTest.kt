package com.foxdebug.acode.bluetooth

import android.app.Application
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29], application = Application::class)
class DeviceFilterTest {
    @Test
    fun aDeviceNeedsEverythingThatAFilterNames() {
        val filter = parse("""[{"services":["a","b"],"namePrefix":"Str"}]""").single()
        assertTrue(filter.matches("Strap", listOf("b", "c", "a")))
        assertFalse(filter.matches("Strap", listOf("a")))
        assertFalse(filter.matches("Watch", listOf("a", "b")))
        assertFalse(filter.matches(null, listOf("a", "b")))
    }

    @Test
    fun aNameHasToBeTheWholeName() {
        val filter = parse("""[{"name":"Strap"}]""").single()
        assertTrue(filter.matches("Strap", emptyList()))
        assertFalse(filter.matches("Strap 2", emptyList()))
    }

    @Test
    fun noFiltersMeansEveryDevice() {
        assertEquals(0, parse("[]").size)
    }

    private fun parse(json: String) = DeviceFilter.parse(JSONArray(json))
}
