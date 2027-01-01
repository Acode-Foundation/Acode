package com.foxdebug.acode.sftp

import android.util.Base64
import com.sshtools.common.knownhosts.HostKeyVerification
import com.sshtools.common.ssh.SshException
import com.sshtools.common.ssh.components.SshPublicKey
import java.util.concurrent.Callable
import java.util.function.BooleanSupplier
import org.json.JSONException
import org.json.JSONObject

/**
 * Connects only to hosts whose key the user trusts.
 *
 * SSH libraries and servers drop a connection that is not logged in after some
 * seconds. So a key that is not trusted yet ends the connection, and a new one
 * is opened once the user has accepted that key.
 */
internal class HostKeyTrust(
    private val endpoint: String,
    private val store: SftpSecurityStore,
    private val prompt: HostKeyPrompt,
    private val isCancelled: BooleanSupplier
) : HostKeyVerification {
    @Volatile
    private var untrusted: HostKey? = null
    @Volatile
    private var acceptedKey: String? = null
    private var failure: JSONObject? = null

    @Throws(SshException::class)
    override fun verifyHost(host: String, publicKey: SshPublicKey): Boolean {
        val key = HostKey(
            publicKey.algorithm,
            publicKey.fingerprint,
            Base64.encodeToString(publicKey.encoded, Base64.NO_WRAP)
        )
        // Every key renewal asks again, and the saved key may be another one by then.
        if (key.encoded == acceptedKey) return true
        try {
            if (key.matches(store.getKnownHost(endpoint))) {
                acceptedKey = key.encoded
                return true
            }
        } catch (error: JSONException) {
            throw SshException(
                "Could not verify the SSH host key",
                SshException.HOST_KEY_ERROR,
                error
            )
        }
        untrusted = key
        return false
    }

    @Throws(Exception::class)
    fun <T> connect(open: Callable<T>): T {
        while (true) {
            untrusted = null
            val result = runCatching { open.call() }
            val key = untrusted
            if (key == null || isCancelled.asBoolean || !confirm(key)) {
                return result.getOrThrow()
            }
        }
    }

    fun takeFailure(): JSONObject? = failure.also { failure = null }

    private fun confirm(key: HostKey): Boolean = prompt.takeTurn {
        val saved = store.getKnownHost(endpoint)
        // Another connection may have asked about this key meanwhile.
        if (key.matches(saved)) return@takeTurn true

        val savedFingerprint = saved?.optString("fingerprint")
        val accepted = if (savedFingerprint == null) {
            confirmUnknown(key)
        } else {
            confirmChanged(key, savedFingerprint)
        }
        if (accepted) {
            store.trustHost(endpoint, key.algorithm, key.fingerprint, key.encoded)
        } else {
            failure = rejection(key, savedFingerprint)
        }
        accepted
    }

    private fun confirmUnknown(key: HostKey) = prompt.confirm(
        "Unknown SSH host",
        "This is the first connection to $endpoint.\n\n" +
            "Key type: ${key.algorithm}\nFingerprint: ${key.fingerprint}\n\n" +
            "Verify this fingerprint before trusting the host.",
        "Trust and connect"
    )

    private fun confirmChanged(key: HostKey, savedFingerprint: String) = prompt.confirm(
        "SSH host key changed",
        "The identity of $endpoint has changed. This is normal after a server reinstall, " +
            "but it can also mean someone is intercepting the connection.\n\n" +
            "Saved: $savedFingerprint\nReceived: ${key.fingerprint}\n\n" +
            "Replace the saved key only if the received fingerprint matches your server.",
        "Replace key and connect"
    )

    private fun rejection(key: HostKey, savedFingerprint: String?) = JSONObject()
        .put("code", if (savedFingerprint == null) "HOST_KEY_REJECTED" else "HOST_KEY_CHANGED")
        .put("host", endpoint)
        .put("fingerprint", key.fingerprint)
        .put("nonRetryable", true)
        .putOpt("expectedFingerprint", savedFingerprint)

    private class HostKey(val algorithm: String, val fingerprint: String, val encoded: String) {
        fun matches(saved: JSONObject?): Boolean {
            if (saved == null) return false
            val savedKey = saved.optString("publicKey")
            return if (savedKey.isEmpty()) {
                fingerprint == saved.optString("fingerprint")
            } else {
                encoded == savedKey
            }
        }
    }
}
