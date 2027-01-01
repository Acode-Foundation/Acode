package com.foxdebug.acode.terminal

import java.util.Collections
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamHandlerTest {
    private val lines = Collections.synchronizedList(mutableListOf<String>())

    @Test
    fun theLastOutputArrivesBeforeTheExit() {
        val exitCode = run("i=0; while [ \$i -lt 500 ]; do echo \$i; i=\$((i+1)); done; echo failed >&2; exit 3") {
            Thread.sleep(1)
        }
        assertEquals(3, exitCode)
        assertEquals(501, lines.size)
        assertTrue("failed" in lines)
    }

    @Test
    fun aServerLeftRunningDoesNotDelayTheExit() {
        val started = System.currentTimeMillis()
        assertEquals(0, run("sleep 20 & echo started"))
        assertTrue(System.currentTimeMillis() - started < 5_000)
        assertEquals(listOf("started"), lines)
    }

    private fun run(command: String, onLine: () -> Unit = {}): Int {
        val listener = StreamHandler.OutputListener { line ->
            onLine()
            lines += line
        }
        return StreamHandler.streamUntilExit(ProcessBuilder("sh", "-c", command).start(), listener, listener)
    }
}
