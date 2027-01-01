package com.foxdebug.acode.terminal

import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class ProcessUtilsTest {
    @Test
    fun aProcessThatIgnoresThePoliteSignalIsKilled() {
        val process = ProcessBuilder("sh", "-c", "trap '' TERM; echo ready; while :; do sleep 1; done").start()
        process.inputStream.bufferedReader().readLine()
        ProcessUtils.killProcessTree(process)
        assertTrue(process.waitFor(5, TimeUnit.SECONDS))
    }
}
