import CSSH2
import Foundation

/// Uploads next to the remote file and renames over it, so a dropped connection
/// cannot damage the original. When a rename could change who can access the
/// file, writes in place and keeps the upload next to it until that is done.
extension SFTPClient {
    // Fixed for this process, so the next save replaces what a dropped one left.
    private static let temporaryName = ".acode-" + UUID().uuidString + ".tmp"

    func upload(_ local: String, to remote: String) throws {
        let url = try AppFiles.shared.resolve(local)
        try AppFiles.shared.coordinate(url) { url in
            // Writing in place empties the remote file first, so open the local one before that.
            let input = try FileHandle(forReadingFrom: url)
            defer { try? input.close() }
            guard let target = try resolveLink(remote) else { return try overwrite(remote, with: input) }
            let original = try find(target, follow: true)
            if let original, original.permissions & 0o170000 != 0o100000 { return try overwrite(target, with: input) }
            // Renaming only needs folder access, so check that the file is writable.
            if original != nil { try withFile(target, flags: LIBSSH2_FXF_WRITE) { _ in } }
            let canReplace = try original == nil || self.canReplace(target)

            let temporary = ((target as NSString).deletingLastPathComponent as NSString).appendingPathComponent(Self.temporaryName)
            guard let file = try createTemporary(temporary, mode: original == nil ? 0o644 : 0o600) else { return try overwrite(target, with: input) }
            var isReplaced = false
            do {
                // Others may be able to swap the file at this path, so only use the handle.
                var isReady = false
                try use(file) {
                    try write(input, to: $0)
                    isReady = try canReplace && copyAttributes(original, to: $0)
                }
                isReplaced = try isReady && replace(target, with: temporary)
            } catch let error as SFTPFailure {
                try? unlink(temporary)
                throw error
            }
            if !isReplaced {
                try overwrite(target, with: input)
                try unlink(temporary)
            }
        }
    }

    private func overwrite(_ remote: String, with input: FileHandle) throws {
        try withFile(remote, flags: LIBSSH2_FXF_WRITE | LIBSSH2_FXF_CREAT | LIBSSH2_FXF_TRUNC) { try write(input, to: $0) }
    }

    private func write(_ input: FileHandle, to file: OpaquePointer) throws {
        try input.seek(toOffset: 0)
        while let data = try input.read(upToCount: 32768), !data.isEmpty { try write(data, to: file) }
    }

    /// Whether the server shows that the file has no access control list or other
    /// hard links. SFTP does not report them, so this runs `ls` over SSH.
    private func canReplace(_ path: String) throws -> Bool {
        guard canRunCommands else { return false }
        let command = "ls -ldn -- '" + path.replacingOccurrences(of: "'", with: "'\\''") + "' && ls -ldn /bin/ls"
        var output = ""
        do { output = try SSHChannel(connection: connection).output(of: command, timeout: 8) }
        catch { guard connection.isConnected else { throw error } }
        // BusyBox and Toybox do not show access control lists.
        let isLimited = output.contains(#/(?m) -> \S*(busybox|toybox)$/#)
        guard !isLimited, let match = output.firstMatch(of: #/(?m)^-[\w-]{9}([+.@]?) +(\d+) /#) else {
            canRunCommands = false
            return false
        }
        // macOS shows @ for extended attributes, even if there is also an access control list.
        return match.1 != "+" && match.1 != "@" && match.2 == "1"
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

    /// Returns nil when the folder does not allow new files.
    private func createTemporary(_ path: String, mode: Int) throws -> OpaquePointer? {
        do { try unlink(path) } catch is SFTPFailure {}
        do {
            return try open(path, flags: LIBSSH2_FXF_WRITE | LIBSSH2_FXF_CREAT | LIBSSH2_FXF_EXCL, mode: mode)
        } catch let error as SFTPFailure where error.code == LIBSSH2_FX_PERMISSION_DENIED { return nil }
    }

    private func copyAttributes(_ original: LIBSSH2_SFTP_ATTRIBUTES?, to temporary: OpaquePointer) throws -> Bool {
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

    private func attributes(_ file: OpaquePointer) throws -> LIBSSH2_SFTP_ATTRIBUTES {
        connection.begin()
        var attributes = LIBSSH2_SFTP_ATTRIBUTES()
        try check { libssh2_sftp_fstat_ex(file, &attributes, 0) }
        return attributes
    }

    private func setAttributes(_ attributes: inout LIBSSH2_SFTP_ATTRIBUTES, of file: OpaquePointer) throws {
        connection.begin()
        try check { libssh2_sftp_fstat_ex(file, &attributes, 1) }
    }

    private func unlink(_ path: String) throws {
        connection.begin()
        try check { libssh2_sftp_unlink_ex(handle, path, UInt32(path.utf8.count)) }
    }
}
