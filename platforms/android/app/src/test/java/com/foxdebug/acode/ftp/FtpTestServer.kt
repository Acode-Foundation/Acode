package com.foxdebug.acode.ftp

import java.io.BufferedReader
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import kotlin.concurrent.thread

/** Minimal FTP server that records the commands and the last file it gets. */
internal class FtpTestServer(
    private val controlTls: SSLContext? = null,
    private val dataTls: SSLContext? = null,
    private val protocols: Array<String> = arrayOf("TLSv1.2", "TLSv1.3")
) : AutoCloseable {
    val commands = CopyOnWriteArrayList<String>()
    val logins = AtomicInteger()

    @Volatile
    var listReply = "226 Done"

    @Volatile
    var uploaded: ByteArray? = null
        private set

    private val server = ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"))
    val port: Int get() = server.localPort

    init {
        serve {
            while (true) {
                val socket = server.accept()
                serve { Session(socket).run() }
            }
        }
    }

    override fun close() = server.close()

    private fun serve(task: () -> Unit) {
        thread(isDaemon = true) {
            try {
                task()
            } catch (_: IOException) {
                // The client or the test closed the socket.
            }
        }
    }

    private fun secure(socket: Socket, context: SSLContext): SSLSocket {
        val secured = context.socketFactory
            .createSocket(socket, null, socket.port, true) as SSLSocket
        secured.useClientMode = false
        secured.enabledProtocols = protocols
        secured.startHandshake()
        return secured
    }

    private inner class Session(private var control: Socket) {
        private lateinit var passive: ServerSocket

        fun run() {
            reply("220 Ready")
            var reader = reader()
            while (true) {
                val line = reader.readLine() ?: return
                commands += line
                when (line.substringBefore(' ')) {
                    "AUTH" -> {
                        reply("234 Proceed")
                        control = secure(control, checkNotNull(controlTls))
                        reader = reader()
                    }
                    "USER" -> reply("331 Password")
                    "PASS" -> {
                        logins.incrementAndGet()
                        reply("230 Logged in")
                    }
                    "PORT", "EPRT" -> reply("500 Illegal PORT command")
                    "PASV" -> {
                        passive = ServerSocket(0, 1, server.inetAddress)
                        val port = passive.localPort
                        reply("227 Passive (127,0,0,1,${port / 256},${port % 256})")
                    }
                    "LIST" -> {
                        reply("150 Listing")
                        reply(if (sendListing()) listReply else "522 session reuse required")
                    }
                    "RETR" -> {
                        reply("150 Sending")
                        resetTransfer()
                        reply("426 Transfer aborted")
                    }
                    "STOR" -> {
                        reply("150 Receiving")
                        reply(if (receiveUpload()) "226 Done" else "426 Connection reset")
                    }
                    "DELE" -> reply("550 Not found")
                    "SYST" -> reply("215 UNIX Type: L8")
                    else -> reply("200 OK")
                }
            }
        }

        private fun sendListing(): Boolean = acceptData { plain ->
            val data = dataTls?.let { secure(plain, it) } ?: plain
            if (dataTls != null && dataTls === controlTls && !isResumed(data as SSLSocket)) {
                return@acceptData false
            }
            data.getOutputStream().write("-rw-r--r-- 1 u g 5 Jan 01 2026 hello.txt\r\n".toByteArray())
            data.close()
            true
        }

        /** Returns false if the client resets the connection instead of closing it. */
        private fun receiveUpload(): Boolean = acceptData { plain ->
            val data = dataTls?.let { secure(plain, it) } ?: plain
            uploaded = data.getInputStream().readBytes()
            try {
                plain.getInputStream().read() < 0
            } catch (_: IOException) {
                false
            }
        }

        private fun resetTransfer() = acceptData { data ->
            data.setSoLinger(true, 0)
        }

        private fun <T> acceptData(transfer: (Socket) -> T): T =
            passive.use { listener -> listener.accept().use(transfer) }

        /** A TLS 1.3 session has no ID, so this only checks TLS 1.2. */
        private fun isResumed(data: SSLSocket): Boolean {
            if (data.session.protocol != "TLSv1.2") return true
            return data.session.id.contentEquals((control as SSLSocket).session.id)
        }

        private fun reader(): BufferedReader = control.getInputStream().bufferedReader()

        private fun reply(line: String) =
            control.getOutputStream().write("$line\r\n".toByteArray())
    }
}
