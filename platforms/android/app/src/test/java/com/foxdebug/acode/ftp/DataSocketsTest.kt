package com.foxdebug.acode.ftp

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class DataSocketsTest {
    // Android resets a connection closed with unread TLS 1.3 session tickets. The
    // JVM's TLS sockets read them first, so an FTPS upload test can't show this.
    @Test
    fun closeReadsWhatIsLeftUntilTheServerIsDone() {
        val content = ByteArray(1000) { it.toByte() }
        val serverIsDone = AtomicBoolean()
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
            val received = CompletableFuture.supplyAsync {
                server.accept().use { peer ->
                    peer.getOutputStream().write(ByteArray(500))
                    peer.getInputStream().readBytes().also {
                        Thread.sleep(200)
                        serverIsDone.set(true)
                    }
                }
            }
            val socket = DataSockets(21).createSocket()
            socket.connect(server.localSocketAddress)
            socket.getOutputStream().write(content)
            socket.close()

            assertTrue(serverIsDone.get())
            assertArrayEquals(content, received.get(5, TimeUnit.SECONDS))
        }
    }
}
