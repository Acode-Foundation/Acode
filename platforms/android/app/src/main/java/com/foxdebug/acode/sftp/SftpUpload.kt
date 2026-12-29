package com.foxdebug.acode.sftp

import com.sshtools.client.sftp.SftpChannel
import com.sshtools.client.sftp.SftpClient
import com.sshtools.client.sftp.TransferCancelledException
import com.sshtools.common.permissions.PermissionDeniedException
import com.sshtools.common.sftp.PosixPermissions.PosixPermissionsBuilder
import com.sshtools.common.sftp.SftpFileAttributes
import com.sshtools.common.sftp.SftpFileAttributes.SftpFileAttributesBuilder
import com.sshtools.common.sftp.SftpStatusException
import com.sshtools.common.ssh.SshException
import java.io.IOException
import java.util.UUID

/**
 * Uploads next to the remote file and renames over it, so a dropped connection
 * cannot damage the original. Writes in place when a rename would change the
 * file's owner, or when the server or folder does not allow it.
 */
internal object SftpUpload {
    // Fixed for this process, so the next save replaces what a dropped one left.
    private val temporaryName = ".acode-${UUID.randomUUID()}.tmp"
    private const val PRIVATE_MODE = 384L // 0600

    @JvmStatic
    @Synchronized
    @Throws(
        IOException::class,
        SftpStatusException::class,
        SshException::class,
        TransferCancelledException::class,
        PermissionDeniedException::class
    )
    fun put(sftp: SftpClient, local: String, remote: String) {
        val target = sftp.resolveLink(remote) ?: return sftp.put(local, remote)
        val original = findOrNull { sftp.stat(target) }
        if (original != null) {
            if (!original.isFile) return sftp.put(local, target)
            // Renaming only needs folder access, so check that the file is writable.
            sftp.subsystemChannel.openFile(target, SftpChannel.OPEN_WRITE).close()
        }

        val temporary = target.substringBeforeLast('/') + "/" + temporaryName
        if (!sftp.createTemporary(temporary, isPrivate = original != null)) {
            return sftp.put(local, target)
        }
        try {
            sftp.put(local, temporary)
            val replaced = sftp.copyAttributes(original, temporary) &&
                sftp.replace(target, temporary)
            if (!replaced) {
                sftp.put(local, target)
                sftp.rm(temporary)
            }
        } catch (error: SftpStatusException) {
            sftp.removeIfPossible(temporary)
            throw error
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

    /** Returns false when the folder does not allow new files. */
    private fun SftpClient.createTemporary(path: String, isPrivate: Boolean): Boolean {
        removeIfPossible(path)
        val attributes = attributesBuilder()
        if (isPrivate) {
            attributes.withPermissions(
                PosixPermissionsBuilder.create().fromBitmask(PRIVATE_MODE).build()
            )
        }
        val flags = SftpChannel.OPEN_WRITE or
            SftpChannel.OPEN_CREATE or
            SftpChannel.OPEN_EXCLUSIVE
        return try {
            subsystemChannel.openFile(path, flags, attributes.build()).close()
            true
        } catch (error: SftpStatusException) {
            if (error.status != SftpStatusException.SSH_FX_PERMISSION_DENIED) throw error
            false
        }
    }

    private fun SftpClient.copyAttributes(
        original: SftpFileAttributes?,
        temporary: String
    ): Boolean {
        if (original == null) return true
        return try {
            val attributes = attributesBuilder().withPermissions(original.permissions())
            if (!original.hasSameOwner(stat(temporary))) {
                attributes.withUid(original.uid()).withGid(original.gid())
            }
            setAttributes(temporary, attributes.build())
            val copied = stat(temporary)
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

    private fun SftpClient.attributesBuilder() = SftpFileAttributesBuilder.ofType(
        SftpFileAttributes.SSH_FILEXFER_TYPE_REGULAR,
        subsystemChannel.charsetEncoding
    )
}
