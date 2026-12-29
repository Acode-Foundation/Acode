package com.foxdebug.acode.ftp

import org.apache.commons.net.ftp.FTP
import org.apache.commons.net.ftp.FTPClient
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import javax.net.ssl.SSLException

class DataConnectionTest {
    private val certificates = TestCertificates()

    @Test
    fun resumesTheControlSessionForEveryTransfer() {
        val tls = certificates.server("localhost")
        FtpTestServer(tls, tls).use { server ->
            val client = connect(server)

            repeat(3) {
                assertEquals(1, client.listFiles("/").size)
                assertEquals(226, client.replyCode)
            }
            assertTrue("PROT P" in server.commands)
            client.disconnect()
        }
    }

    @Test
    fun connectsToServersThatRequireTls13() {
        val tls = certificates.server("localhost")
        FtpTestServer(tls, tls, arrayOf("TLSv1.3")).use { server ->
            val client = connect(server)

            assertEquals(1, client.listFiles("/").size)
            client.disconnect()
        }
    }

    @Test
    fun closesTls13UploadsWithoutResettingThem() {
        val tls = certificates.server("localhost")
        val content = ByteArray(100_000) { it.toByte() }
        FtpTestServer(tls, tls, arrayOf("TLSv1.3")).use { server ->
            val client = connect(server)
            client.setFileType(FTP.BINARY_FILE_TYPE)

            assertTrue(client.storeFile("/a.bin", content.inputStream()))
            assertEquals(226, client.replyCode)
            assertArrayEquals(content, server.uploaded)
            client.disconnect()
        }
    }

    @Test
    fun rejectsADataCertificateForAnotherHost() {
        FtpTestServer(
            certificates.server("localhost"),
            certificates.server("other.test")
        ).use { server ->
            val client = connect(server)

            assertThrows(SSLException::class.java) { client.listFiles("/") }
            assertFalse(client.isConnected)
        }
    }

    @Test
    fun usesPassiveModeWhenTheServerRefusesActive() {
        FtpTestServer().use { server ->
            val client = PlainFtpClient()
            client.connect("localhost", server.port)
            client.login("user", "password")
            client.enterLocalActiveMode()

            assertEquals(1, client.listFiles("/").size)
            assertEquals(
                FTPClient.PASSIVE_LOCAL_DATA_CONNECTION_MODE,
                client.dataConnectionMode
            )
            client.disconnect()
        }
    }

    private fun connect(server: FtpTestServer) =
        ProtectedFtpClient(certificates.client()).apply {
            connect("localhost", server.port)
            enterLocalPassiveMode()
            assertTrue(login("user", "password"))
            protectDataConnections()
        }
}
