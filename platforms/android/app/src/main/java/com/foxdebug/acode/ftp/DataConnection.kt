package com.foxdebug.acode.ftp

import org.apache.commons.net.ftp.FTPClient
import org.apache.commons.net.ftp.FTPReply
import java.io.IOException
import java.net.Socket

internal object DataConnection {
    private const val DISCONNECT_TIMEOUT_MS = 1000

    fun interface Transfer<T> {
        @Throws(IOException::class)
        fun run(): T
    }

    /** Opens a data socket, in passive mode if the server refuses active mode. */
    @Throws(IOException::class)
    fun open(client: FTPClient, connect: Transfer<Socket?>): Socket? = transfer(client) {
        val socket = connect.run()
        if (socket != null || !client.isActiveModeRefused()) {
            socket
        } else {
            client.enterLocalPassiveMode()
            connect.run()
        }
    }

    /**
     * Disconnects the client if [transfer] fails. The server's reply to it is
     * still pending and would be read as the answer to the next command.
     */
    @JvmStatic
    @Throws(IOException::class)
    fun <T> transfer(client: FTPClient, transfer: Transfer<T>): T = try {
        transfer.run()
    } catch (error: IOException) {
        try {
            // Closing a TLS connection can wait for the server's answer.
            if (client.isConnected) client.soTimeout = DISCONNECT_TIMEOUT_MS
            client.disconnect()
        } catch (disconnectError: IOException) {
            error.addSuppressed(disconnectError)
        }
        throw error
    }

    private fun FTPClient.isActiveModeRefused() =
        dataConnectionMode == FTPClient.ACTIVE_LOCAL_DATA_CONNECTION_MODE &&
            (
                replyCode == FTPReply.CANNOT_OPEN_DATA_CONNECTION ||
                    replyCode in FTPReply.UNRECOGNIZED_COMMAND..FTPReply.COMMAND_NOT_IMPLEMENTED_FOR_PARAMETER
            )
}
