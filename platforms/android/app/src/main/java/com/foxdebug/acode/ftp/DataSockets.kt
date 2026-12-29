package com.foxdebug.acode.ftp

import org.apache.commons.net.DefaultSocketFactory
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import javax.net.ServerSocketFactory

/**
 * Opens data sockets that report the control connection's port. Android looks up
 * TLS sessions by host and the socket's port, so this lets data connections
 * resume the control session, which many FTPS servers require.
 */
internal class DataSockets(private val controlPort: Int) : DefaultSocketFactory() {
    val serverFactory = object : ServerSocketFactory() {
        override fun createServerSocket(port: Int) = createServerSocket(port, 0, null)

        override fun createServerSocket(port: Int, backlog: Int) =
            createServerSocket(port, backlog, null)

        override fun createServerSocket(
            port: Int,
            backlog: Int,
            address: InetAddress?
        ): ServerSocket = object : ServerSocket(port, backlog, address) {
            override fun accept(): Socket = DataSocket(controlPort).also { implAccept(it) }
        }
    }

    override fun createSocket(): Socket = DataSocket(controlPort)
}

private class DataSocket(private val controlPort: Int) : Socket() {
    override fun getPort() = controlPort

    override fun close() {
        if (isConnected && !isClosed) {
            try {
                waitForServerToClose()
            } catch (_: IOException) {
                // The server is already gone or takes too long.
            }
        }
        super.close()
    }

    /**
     * TLS 1.3 servers send session tickets that an upload never reads. Closing
     * with unread data resets the connection, and the server reports a failure.
     */
    private fun waitForServerToClose() {
        shutdownOutput()
        soTimeout = CLOSE_TIMEOUT_MS
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        repeat(MAX_UNREAD_BUFFERS) {
            if (getInputStream().read(buffer) < 0) return
        }
    }

    private companion object {
        const val CLOSE_TIMEOUT_MS = 1000
        const val MAX_UNREAD_BUFFERS = 8
    }
}
