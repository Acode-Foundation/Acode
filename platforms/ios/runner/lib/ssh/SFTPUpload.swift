import CSSH2
import Foundation

/// Uploads next to the remote file and renames over it, so a dropped connection
/// cannot damage the original. Writes in place when a rename would change the
/// file's owner, or when the server or folder does not allow it.
extension SFTPClient {
    // Fixed for this process, so the next save replaces what a dropped one left.
    private static let temporaryName = ".acode-" + UUID().uuidString + ".tmp"

    func upload(_ local: String, to remote: String) throws {
        let url = try AppFiles.shared.resolve(local)
        try AppFiles.shared.coordinate(url) { url in
            guard let target = try resolveLink(remote) else { return try overwrite(remote, with: url) }
            let original = try find(target, follow: true)
            if let original, original.permissions & 0o170000 != 0o100000 { return try overwrite(target, with: url) }
            // Renaming only needs folder access, so check that the file is writable.
            if original != nil { try withFile(target, flags: LIBSSH2_FXF_WRITE) { _ in } }

            let temporary = ((target as NSString).deletingLastPathComponent as NSString).appendingPathComponent(Self.temporaryName)
            guard try createTemporary(temporary, mode: original == nil ? 0o644 : 0o600) else { return try overwrite(target, with: url) }
            do {
                try overwrite(temporary, with: url)
                if try !copyAttributes(original, to: temporary) || !replace(target, with: temporary) {
                    try overwrite(target, with: url)
                    try unlink(temporary)
                }
            } catch let error as SFTPFailure {
                try? unlink(temporary)
                throw error
            }
        }
    }

    private func overwrite(_ remote: String, with url: URL) throws {
        let input = try FileHandle(forReadingFrom: url)
        defer { try? input.close() }
        try withFile(remote, flags: LIBSSH2_FXF_WRITE | LIBSSH2_FXF_CREAT | LIBSSH2_FXF_TRUNC) { file in
            while let data = try input.read(upToCount: 32768), !data.isEmpty { try write(data, to: file) }
        }
    }

    /// Returns the file a link points to, or nil when it cannot be resolved.
    private func resolveLink(_ path: String) throws -> String? {
        guard let attributes = try find(path), isLink(attributes) else { return path }
        do {
            let target = try realPath(path)
            guard let resolved = try find(target), !isLink(resolved) else { return nil }
            return target
        } catch is SFTPFailure { return nil }
    }

    private func find(_ path: String, follow: Bool = false) throws -> LIBSSH2_SFTP_ATTRIBUTES? {
        do { return try attributes(path, follow: follow) }
        catch let error as SFTPFailure where error.isMissing { return nil }
    }

    private func isLink(_ attributes: LIBSSH2_SFTP_ATTRIBUTES) -> Bool { attributes.permissions & 0o170000 == 0o120000 }

    /// Returns false when the folder does not allow new files.
    private func createTemporary(_ path: String, mode: Int) throws -> Bool {
        do { try unlink(path) } catch is SFTPFailure {}
        do {
            try withFile(path, flags: LIBSSH2_FXF_WRITE | LIBSSH2_FXF_CREAT | LIBSSH2_FXF_EXCL, mode: mode) { _ in }
            return true
        } catch let error as SFTPFailure where error.code == LIBSSH2_FX_PERMISSION_DENIED { return false }
    }

    private func copyAttributes(_ original: LIBSSH2_SFTP_ATTRIBUTES?, to temporary: String) throws -> Bool {
        guard let original else { return true }
        do {
            var wanted = LIBSSH2_SFTP_ATTRIBUTES()
            wanted.flags = UInt(LIBSSH2_SFTP_ATTR_PERMISSIONS)
            wanted.permissions = original.permissions & 0o7777
            if try !hasSameOwner(original, attributes(temporary)) {
                wanted.flags |= UInt(LIBSSH2_SFTP_ATTR_UIDGID)
                wanted.uid = original.uid; wanted.gid = original.gid
            }
            try setAttributes(&wanted, of: temporary)
            let copied = try attributes(temporary)
            return hasSameOwner(original, copied) && copied.permissions & 0o7777 == original.permissions & 0o7777
        } catch is SFTPFailure { return false }
    }

    private func hasSameOwner(_ first: LIBSSH2_SFTP_ATTRIBUTES, _ second: LIBSSH2_SFTP_ATTRIBUTES) -> Bool {
        first.uid == second.uid && first.gid == second.gid
    }

    private func replace(_ target: String, with temporary: String) throws -> Bool {
        connection.begin()
        let result = try connection.integer { Int(libssh2_sftp_posix_rename_ex(handle, temporary, temporary.utf8.count, target, target.utf8.count)) }
        if result == 0 { return true }
        // libssh2 reports a missing extension itself, so it is not an SFTPFailure.
        guard connection.isConnected else { throw failure() }
        return false
    }

    private func setAttributes(_ attributes: inout LIBSSH2_SFTP_ATTRIBUTES, of path: String) throws {
        connection.begin()
        try check { libssh2_sftp_stat_ex(handle, path, UInt32(path.utf8.count), LIBSSH2_SFTP_SETSTAT, &attributes) }
    }

    private func unlink(_ path: String) throws {
        connection.begin()
        try check { libssh2_sftp_unlink_ex(handle, path, UInt32(path.utf8.count)) }
    }
}
