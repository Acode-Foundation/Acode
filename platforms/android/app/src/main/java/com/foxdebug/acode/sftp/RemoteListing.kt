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
    private val listing = Regex("""^-([\w-]{9})([+.@]?) +(\d+) """, RegexOption.MULTILINE)

    // Other versions of ls, such as BusyBox, may not show access control lists.
    private val fullLs = Regex("""^(ls \(GNU coreutils\).*|Darwin)$""", RegexOption.MULTILINE)
    private val attribute = Regex("""^(?!security\.selinux$)[a-z0-9]+\..+$""", RegexOption.MULTILINE)
    private val attributesChecked = Regex("""^checked$""", RegexOption.MULTILINE)
    private val securityLabel = Regex("""^[^\s:]+:[^\s:]+:[^\s:]+\S*(?= )""")

    // SFTP-only accounts can't run commands, so don't ask them on every save.
    private var unsupported = WeakReference<SshClient>(null)

    /** Whether renaming [temporary] over [path] keeps everything that SFTP does not report. */
    fun canReplace(ssh: SshClient, path: String, temporary: String): Boolean {
        // A line break in the name could imitate the line of another file.
        if (unsupported.get() === ssh || '\n' in path) return false
        // Some versions of ls only show the access control list of the first file they list.
        val output = ssh.run(
            "ls -ldn -- ${quote(path)} && ls -ldn -- ${quote(temporary)} && ls --version || uname -s"
        )
        val file = parse(output)
        if (file == null) {
            unsupported = WeakReference(ssh)
            return false
        }
        return file.isReplaceable &&
            (!file.mayHideAttributes || ssh.hasNoAttributes(path)) &&
            (!file.hasSecurityLabel || ssh.hasSameLabel(path, temporary))
    }

    /**
     * Reads the lines of the original and the temporary file. Returns null when the
     * output can't show whether they have an access control list.
     */
    fun parse(output: String): ListedFile? {
        val matches = listing.findAll(output).toList()
        val version = fullLs.find(output)?.value
        if (matches.size != 2 || version == null) return null
        val (mode, marker, links) = matches[0].destructured
        // PosixPermissions drops the setuid, setgid and sticky bits, so they can't be copied.
        val hasSpecialBits = mode.any { it in "sStT" }
        // A new file can inherit an access control list from its folder. macOS shows @ for
        // extended attributes, even if there is also an access control list.
        val hasAccessRules = matches.any { it.groupValues[2] in setOf("+", "@") }
        return ListedFile(
            isReplaceable = !hasSpecialBits && !hasAccessRules && links == "1",
            hasSecurityLabel = marker == ".",
            mayHideAttributes = version != "Darwin"
        )
    }

    /** Whether the output shows that there are none, apart from the SELinux label. */
    fun parseNoAttributes(output: String) =
        attributesChecked.containsMatchIn(output) && !attribute.containsMatchIn(output)

    fun parseSecurityLabel(output: String) = securityLabel.find(output)?.value

    /** Samba, for example, keeps Windows permissions in an attribute that `ls` doesn't show. */
    private fun SshClient.hasNoAttributes(path: String): Boolean {
        val script = "import os,sys;print(*os.listxattr(sys.argv[1]),\"checked\",sep=\"\\n\")"
        return parseNoAttributes(
            run("getfattr -m - -- ${quote(path)} && echo checked || python3 -I -c '$script' ${quote(path)}")
        )
    }

    private fun SshClient.hasSameLabel(path: String, temporary: String): Boolean {
        val label = securityLabel(path) ?: return false
        return label == securityLabel(temporary)
    }

    private fun SshClient.securityLabel(path: String) =
        parseSecurityLabel(run("ls -dZ -- ${quote(path)}"))

    /** Returns nothing when the command is refused or takes too long. */
    private fun SshClient.run(command: String): String {
        val output = CommandOutput()
        try {
            val channel = openSessionChannel(TIMEOUT_MS, true)
            try {
                channel.addEventListener(output)
                if (channel.executeCommand(command).waitFor(TIMEOUT_MS).isSuccess) {
                    channel.sendEOF()
                    if (output.await()) return output.toString()
                }
            } finally {
                channel.close()
            }
        } catch (_: SshException) {
            // The account may not be allowed to run commands.
        }
        return ""
    }

    private fun quote(path: String) = "'" + path.replace("'", "'\\''") + "'"

    class ListedFile(
        val isReplaceable: Boolean,
        val hasSecurityLabel: Boolean,
        val mayHideAttributes: Boolean
    )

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
