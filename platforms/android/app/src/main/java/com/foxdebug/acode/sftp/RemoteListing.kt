package com.foxdebug.acode.sftp

import com.sshtools.client.SshClient
import com.sshtools.common.ssh.Channel
import com.sshtools.common.ssh.ChannelEventListener
import com.sshtools.common.ssh.SshException
import java.lang.ref.WeakReference
import java.nio.ByteBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Reads what SFTP does not report about a file by running `ls` over SSH. */
internal object RemoteListing {
    private const val TIMEOUT_MS = 8000L
    private val listing = Regex("""^-[\w-]{9}([+.@]?) +(\d+) """, RegexOption.MULTILINE)

    // SFTP-only accounts can't run commands, so don't ask them on every save.
    private var unsupported = WeakReference<SshClient>(null)

    /** Whether the file has an access control list or other hard links. */
    fun hasRulesOrLinks(ssh: SshClient, path: String): Boolean {
        if (unsupported.get() === ssh) return false
        val match = listing.find(ssh.run("ls -ldn -- ${quote(path)}"))
        if (match == null) {
            unsupported = WeakReference(ssh)
            return false
        }
        val (marker, links) = match.destructured
        return marker == "+" || links != "1"
    }

    private fun SshClient.run(command: String): String {
        val output = CommandOutput()
        try {
            val channel = openSessionChannel(TIMEOUT_MS, true)
            try {
                channel.addEventListener(output)
                channel.executeCommand(command).waitFor(TIMEOUT_MS)
                channel.sendEOF()
                output.await()
            } finally {
                channel.close()
            }
        } catch (_: SshException) {
            // The account may not be allowed to run commands.
        }
        return output.toString()
    }

    private fun quote(path: String) = "'" + path.replace("'", "'\\''") + "'"

    /** Collects output as it arrives, because a closed channel can't be read. */
    private class CommandOutput : ChannelEventListener {
        private val text = StringBuffer()
        private val finished = CountDownLatch(1)

        override fun onChannelDataIn(channel: Channel, data: ByteBuffer) {
            text.append(Charsets.UTF_8.decode(data))
        }

        override fun onChannelEOF(channel: Channel) = finished.countDown()

        override fun onChannelClose(channel: Channel) = finished.countDown()

        fun await() = finished.await(TIMEOUT_MS, TimeUnit.MILLISECONDS)

        override fun toString() = text.toString()
    }
}
