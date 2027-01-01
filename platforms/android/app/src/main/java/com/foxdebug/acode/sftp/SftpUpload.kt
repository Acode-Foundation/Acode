package com.foxdebug.acode.sftp

import com.sshtools.client.SshClient
import com.sshtools.client.sftp.SftpChannel
import com.sshtools.client.sftp.SftpClient
import com.sshtools.client.sftp.SftpHandle
import com.sshtools.client.sftp.StatVfs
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
 *
 * A rename gives the path a new inode, so programs that hold on to the old one,
 * such as a Docker bind mount of a single file, don't see the new content.
 */
internal object SftpUpload {
    private val processID = UUID.randomUUID()
    private const val PRIVATE_MODE = 384L // 0600
    private const val AUTOMATIC = -1
    private const val WRITE_BUFFER_SIZE = 1_024_000

    // Special folders such as /proc report that a new file's path does not exist.
    private val cannotCreateStatuses = setOf(
        SftpStatusException.SSH_FX_FAILURE,
        SftpStatusException.SSH_FX_FILE_ALREADY_EXISTS,
        SftpStatusException.SSH_FX_PERMISSION_DENIED,
        SftpStatusException.SSH_FX_NO_SUCH_FILE,
        SftpStatusException.SSH_FX_NO_SUCH_PATH,
        SftpStatusException.SSH_FX_OP_UNSUPPORTED,
        SftpStatusException.SSH_FX_WRITE_PROTECT
    )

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

        File(local).inputStream().use {
            sftp.putSafely(ssh, target, original, it, local)
        }
    }

    private fun SftpClient.putSafely(
        ssh: SshClient,
        target: String,
        original: SftpFileAttributes?,
        content: InputStream,
        local: String
    ) {
        val temporary = target.substringBeforeLast('/') + "/" + temporaryName(target)
        val handle = createTemporary(temporary, isPrivate = original != null)
            ?: return put(local, target)
        val isReplaced = try {
            // Others may be able to swap the file at this path, so only use the handle.
            val isReady = handle.use {
                it.write(content, local)
                original == null ||
                    RemoteListing.canReplace(ssh, target, temporary) &&
                    it.copyAttributes(original, subsystemChannel)
            }
            isReady && replace(target, temporary)
        } catch (error: SftpStatusException) {
            removeIfPossible(temporary)
            throw error
        }
        if (!isReplaced) {
            put(local, target)
            removeIfPossible(temporary)
        }
    }

    /**
     * Stays the same for a file while the app runs, so its next save replaces what
     * a dropped one left. Saving another file must not remove that, because it can
     * be the only complete copy.
     */
    private fun temporaryName(target: String) =
        ".acode-${UUID.nameUUIDFromBytes("$processID$target".toByteArray())}.tmp"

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
            if (error.status !in cannotCreateStatuses) throw error
            // OpenSSH also reports a full disk as a failure. Writing in place would then empty
            // the original and fail, so first find out that something else is the reason.
            if (error.status == SftpStatusException.SSH_FX_FAILURE &&
                findOrNull { statLink(path) } == null &&
                !isReadOnly(path.substringBeforeLast('/') + "/")
            ) throw error
            null
        }
    }

    private fun SftpClient.isReadOnly(folder: String): Boolean = try {
        statVFS(folder).mountFlag and StatVfs.SSH_FXE_STATVFS_ST_RDONLY.toLong() != 0L
    } catch (_: SftpStatusException) {
        false
    }

    private fun SftpHandle.write(content: InputStream, name: String) =
        performOptimizedWrite(name, AUTOMATIC, AUTOMATIC, content, WRITE_BUFFER_SIZE, null, 0)

    private fun SftpHandle.copyAttributes(
        original: SftpFileAttributes,
        channel: SftpChannel
    ): Boolean {
        // From version 4, SFTP reports owners by name instead of by number.
        val hasOwnerNumbers = original.hasUid() && original.hasGid()
        val hasOwnerNames = original.hasUsername() && original.hasGroup()
        if (!hasOwnerNumbers && !hasOwnerNames) return false
        return try {
            // OpenSSH applies a new mode even when it refuses the new owner. That could let
            // the wrong group read the file, so only copy the mode once the owner is right.
            if (!original.hasSameOwner(attributes)) {
                if (!hasOwnerNumbers) return false
                val owner = channel.attributesBuilder()
                setAttributes(owner.withUid(original.uid()).withGid(original.gid()).build())
                if (!original.hasSameOwner(attributes)) return false
            }
            val mode = channel.attributesBuilder().withPermissions(original.permissions())
            setAttributes(mode.build())
            val copied = attributes
            original.hasSameOwner(copied) && original.permissions() == copied.permissions()
        } catch (_: SftpStatusException) {
            false
        }
    }

    private fun SftpFileAttributes.hasSameOwner(other: SftpFileAttributes) =
        uidOr() == other.uidOr() &&
            gidOr() == other.gidOr() &&
            usernameOr() == other.usernameOr() &&
            groupOr() == other.groupOr()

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
            // There may be nothing to remove, or the folder may not allow it.
        }
    }

    private fun SftpChannel.attributesBuilder() = SftpFileAttributesBuilder.ofType(
        SftpFileAttributes.SSH_FILEXFER_TYPE_REGULAR,
        charsetEncoding
    )
}
