package com.foxdebug.acode.sftp

import com.sshtools.client.SshClient
import com.sshtools.client.sftp.SftpChannel
import com.sshtools.client.sftp.SftpClient
import com.sshtools.client.sftp.SftpHandle
import com.sshtools.client.sftp.TransferCancelledException
import com.sshtools.common.permissions.PermissionDeniedException
import com.sshtools.common.sftp.PosixPermissions.PosixPermissionsBuilder
import com.sshtools.common.sftp.SftpFileAttributes
import com.sshtools.common.sftp.SftpFileAttributes.SftpFileAttributesBuilder
import com.sshtools.common.sftp.SftpStatusException
import com.sshtools.common.ssh.SshException
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID

/**
 * Uploads next to the remote file and renames over it, so a dropped connection
 * cannot damage the original. When a rename could change who can access the
 * file, writes in place and keeps the upload next to it until that is done.
 */
internal object SftpUpload {
    // Fixed for this process, so the next save replaces what a dropped one left.
    private val temporaryName = ".acode-${UUID.randomUUID()}.tmp"
    private const val PRIVATE_MODE = 384L // 0600
    private const val AUTOMATIC = -1
    private const val WRITE_BUFFER_SIZE = 1_024_000

    @JvmStatic
    @Synchronized
    @Throws(
        IOException::class,
        SftpStatusException::class,
        SshException::class,
        TransferCancelledException::class,
        PermissionDeniedException::class
    )
    fun put(ssh: SshClient, sftp: SftpClient, local: String, remote: String) {
        val target = sftp.resolveLink(remote) ?: return sftp.put(local, remote)
        val original = findOrNull { sftp.stat(target) }
        if (original != null) {
            if (!original.isFile) return sftp.put(local, target)
            // Renaming only needs folder access, so check that the file is writable.
            sftp.subsystemChannel.openFile(target, SftpChannel.OPEN_WRITE).close()
        }

        val canReplace = original == null || RemoteListing.canReplace(ssh, target)
        File(local).inputStream().use {
            sftp.putSafely(target, original, canReplace, it, local)
        }
    }

    private fun SftpClient.putSafely(
        target: String,
        original: SftpFileAttributes?,
        canReplace: Boolean,
        content: InputStream,
        local: String
    ) {
        val temporary = target.substringBeforeLast('/') + "/" + temporaryName
        val handle = createTemporary(temporary, isPrivate = original != null)
            ?: return put(local, target)
        val isReplaced = try {
            // Others may be able to swap the file at this path, so only use the handle.
            val isReady = handle.use {
                it.write(content, local)
                canReplace && it.copyAttributes(original, subsystemChannel)
            }
            isReady && replace(target, temporary)
        } catch (error: SftpStatusException) {
            removeIfPossible(temporary)
            throw error
        }
        if (!isReplaced) {
            put(local, target)
            rm(temporary)
        }
    }

    /** Returns the file a link points to, or null when it cannot be resolved. */
    private fun SftpClient.resolveLink(remote: String): String? {
        val path = if (remote.startsWith("/")) remote else "${pwd()}/$remote"
        if (findOrNull { statLink(path) }?.isLink != true) return path
        return try {
            getAbsolutePath(path).takeUnless { statLink(it).isLink }
        } catch (_: SftpStatusException) {
            null
        }
    }

    private inline fun findOrNull(find: () -> SftpFileAttributes): SftpFileAttributes? = try {
        find()
    } catch (error: SftpStatusException) {
        when (error.status) {
            SftpStatusException.SSH_FX_NO_SUCH_FILE,
            SftpStatusException.SSH_FX_NO_SUCH_PATH -> null
            else -> throw error
        }
    }

    /** Returns null when the folder does not allow new files. */
    private fun SftpClient.createTemporary(path: String, isPrivate: Boolean): SftpHandle? {
        removeIfPossible(path)
        val attributes = subsystemChannel.attributesBuilder()
        if (isPrivate) {
            attributes.withPermissions(
                PosixPermissionsBuilder.create().fromBitmask(PRIVATE_MODE).build()
            )
        }
        val flags = SftpChannel.OPEN_WRITE or
            SftpChannel.OPEN_CREATE or
            SftpChannel.OPEN_EXCLUSIVE
        return try {
            subsystemChannel.openFile(path, flags, attributes.build())
        } catch (error: SftpStatusException) {
            if (error.status != SftpStatusException.SSH_FX_PERMISSION_DENIED) throw error
            null
        }
    }

    private fun SftpHandle.write(content: InputStream, name: String) =
        performOptimizedWrite(name, AUTOMATIC, AUTOMATIC, content, WRITE_BUFFER_SIZE, null, 0)

    private fun SftpHandle.copyAttributes(
        original: SftpFileAttributes?,
        channel: SftpChannel
    ): Boolean {
        if (original == null) return true
        return try {
            val wanted = channel.attributesBuilder().withPermissions(original.permissions())
            if (!original.hasSameOwner(attributes)) {
                wanted.withUid(original.uid()).withGid(original.gid())
            }
            setAttributes(wanted.build())
            val copied = attributes
            original.hasSameOwner(copied) && original.permissions() == copied.permissions()
        } catch (_: SftpStatusException) {
            false
        }
    }

    private fun SftpFileAttributes.hasSameOwner(other: SftpFileAttributes) =
        uidOr() == other.uidOr() && gidOr() == other.gidOr()

    private fun SftpClient.replace(target: String, temporary: String): Boolean = try {
        rename(temporary, target, true)
        true
    } catch (_: SftpStatusException) {
        false
    }

    private fun SftpClient.removeIfPossible(path: String) {
        try {
            rm(path)
        } catch (_: SftpStatusException) {
            // Usually there is nothing to remove.
        }
    }

    private fun SftpChannel.attributesBuilder() = SftpFileAttributesBuilder.ofType(
        SftpFileAttributes.SSH_FILEXFER_TYPE_REGULAR,
        charsetEncoding
    )
}
