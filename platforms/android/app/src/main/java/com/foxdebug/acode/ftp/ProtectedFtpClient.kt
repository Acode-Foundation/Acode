package com.foxdebug.acode.ftp

import org.apache.commons.net.ftp.FTPSClient
import org.apache.commons.net.util.SSLSocketUtils
import java.io.IOException
import java.net.Socket
import java.security.cert.CertificateException
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLSocket

/** Explicit FTPS client that protects data connections like the control one. */
internal class ProtectedFtpClient(private val sslContext: SSLContext) :
    FTPSClient(false, sslContext) {

    init {
        isEndpointCheckingEnabled = true
    }

    /**
     * Prefers TLS 1.2, whose session every data connection can resume. TLS 1.3
     * tickets work once and can run out, so it is only for servers that need it.
     */
    override fun connect(hostname: String, port: Int) {
        setEnabledProtocols(arrayOf("TLSv1.2"))
        try {
            super.connect(hostname, port)
        } catch (error: SSLHandshakeException) {
            if (error.cause is CertificateException) throw error
            disconnect()
            setEnabledProtocols(arrayOf("TLSv1.3"))
            super.connect(hostname, port)
        }
    }

    @Throws(IOException::class)
    fun protectDataConnections() {
        execPBSZ(0)
        execPROT("P")
        // execPROT installs TLS factories that neither check the host name nor
        // resume the control session, so open plain sockets and secure them here.
        val dataSockets = DataSockets(remotePort)
        setSocketFactory(dataSockets)
        setServerSocketFactory(dataSockets.serverFactory)
    }

    override fun _openDataConnection_(command: String?, arg: String?): Socket? =
        DataConnection.open(this) { super._openDataConnection_(command, arg)?.let(::secure) }

    private fun secure(socket: Socket): Socket = try {
        val secured = sslContext.socketFactory
            .createSocket(socket, _hostname_, socket.port, true) as SSLSocket
        secured.enabledProtocols = (_socket_ as SSLSocket).enabledProtocols
        secured.soTimeout = socket.soTimeout
        SSLSocketUtils.enableEndpointNameVerification(secured)
        secured.startHandshake()
        secured
    } catch (error: IOException) {
        socket.close()
        throw error
    }
}
