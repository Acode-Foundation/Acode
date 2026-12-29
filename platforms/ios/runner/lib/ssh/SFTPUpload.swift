import CryptoKit
import CSSH2
import Foundation

/// Uploads next to the remote file and renames over it, so a dropped connection
/// cannot damage the original. When a rename could change who can access the
/// file, writes in place and keeps the upload next to it until that is done.
///
/// A rename gives the path a new inode, so programs that hold on to the old one,
/// such as a Docker bind mount of a single file, don't see the new content.
extension SFTPClient {
    private static let processID = UUID().uuidString
    // Special folders such as /proc report that a new file's path does not exist.
    private static let cannotCreateCodes = [
        LIBSSH2_FX_FAILURE, LIBSSH2_FX_FILE_ALREADY_EXISTS, LIBSSH2_FX_PERMISSION_DENIED, LIBSSH2_FX_NO_SUCH_FILE, LIBSSH2_FX_NO_SUCH_PATH,
        LIBSSH2_FX_OP_UNSUPPORTED, LIBSSH2_FX_WRITE_PROTECT
    ].map { UInt($0) }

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

            let temporary = ((target as NSString).deletingLastPathComponent as NSString).appendingPathComponent(temporaryName(for: target))
            guard let file = try createTemporary(temporary, mode: original == nil ? 0o644 : 0o600) else { return try overwrite(target, with: input) }
            var isReplaced = false
            do {
                // Others may be able to swap the file at this path, so only use the handle.
                var isReady = false
                try use(file) {
                    try write(input, to: $0)
                    if let original {
                        isReady = try canReplace(target, with: temporary) && copyAttributes(original, to: $0)
                    } else { isReady = true }
                }
                isReplaced = try isReady && replace(target, with: temporary)
            } catch let error as SFTPFailure {
                try? unlink(temporary)
                throw error
            }
            if !isReplaced {
                try overwrite(target, with: input)
                try? unlink(temporary)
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

    /// Stays the same for a file while the app runs, so its next save replaces what
    /// a dropped one left. Saving another file must not remove that, because it can
    /// be the only complete copy.
    private func temporaryName(for target: String) -> String {
        let digest = SHA256.hash(data: Data((Self.processID + target).utf8))
        return ".acode-" + digest.prefix(16).map { String(format: "%02x", $0) }.joined() + ".tmp"
    }

    /// Whether renaming the temporary file over the other keeps its access control
    /// list, attributes, hard links and security label. SFTP does not report them,
    /// so this runs `ls` over SSH.
    private func canReplace(_ path: String, with temporary: String) throws -> Bool {
        // A line break in the name could imitate the line of another file.
        guard canRunCommands, !path.unicodeScalars.contains("\n") else { return false }
        // Some versions of ls only show the access control list of the first file they list.
        let output = try run("ls -ldn -- \(quote(path)) && ls -ldn -- \(quote(temporary)) && ls --version || uname -s")
        let files = output.matches(of: #/(?m)^-[\w-]{9}([+.@]?) +(\d+) /#)
        // Other versions of ls, such as BusyBox, may not show access control lists.
        guard files.count == 2, let version = output.firstMatch(of: #/(?m)^(ls \(GNU coreutils\).*|Darwin)$/#) else {
            canRunCommands = false
            return false
        }
        // A new file can inherit an access control list from its folder. macOS shows @ for
        // extended attributes, even if there is also an access control list.
        guard !files.contains(where: { $0.1 == "+" || $0.1 == "@" }), files[0].2 == "1" else { return false }
        if version.1 != "Darwin", try !hasNoAttributes(path) { return false }
        guard files[0].1 == "." else { return true }
        guard let label = try securityLabel(path) else { return false }
        return try label == securityLabel(temporary)
    }

    /// Samba, for example, keeps Windows permissions in an attribute that `ls` doesn't show.
    private func hasNoAttributes(_ path: String) throws -> Bool {
        let script = #"import os,sys;print(*os.listxattr(sys.argv[1]),"checked",sep="\n")"#
        let output = try run("getfattr -m - -- \(quote(path)) && echo checked || python3 -I -c '\(script)' \(quote(path))")
        return output.contains(#/(?m)^checked$/#) && !output.contains(#/(?m)^(?!security\.selinux$)[a-z0-9]+\..+$/#)
    }

    private func securityLabel(_ path: String) throws -> String? {
        try run("ls -dZ -- \(quote(path))").firstMatch(of: #/^[^\s:]+:[^\s:]+:[^\s:]+\S*(?= )/#).map { String($0.0) }
    }

    /// Returns nothing when the account is not allowed to run commands.
    private func run(_ command: String) throws -> String {
        do { return try SSHChannel(connection: connection).output(of: command, timeout: 8) }
        catch {
            guard connection.isConnected else { throw error }
            return ""
        }
    }

    private func quote(_ path: String) -> String { "'" + path.replacingOccurrences(of: "'", with: "'\\''") + "'" }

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
        } catch let error as SFTPFailure where Self.cannotCreateCodes.contains(error.code) {
            // OpenSSH also reports a full disk as a failure. Writing in place would then empty
            // the original and fail, so first find out that something else is the reason.
            if error.code == UInt(LIBSSH2_FX_FAILURE), try find(path) == nil, try !isReadOnly((path as NSString).deletingLastPathComponent) { throw error }
            return nil
        }
    }

    private func isReadOnly(_ folder: String) throws -> Bool {
        connection.begin()
        var status = LIBSSH2_SFTP_STATVFS()
        do { try check { libssh2_sftp_statvfs(handle, folder, folder.utf8.count, &status) } }
        catch {
            guard connection.isConnected else { throw error }
            return false
        }
        return status.f_flag & UInt64(LIBSSH2_SFTP_ST_RDONLY) != 0
    }

    private func copyAttributes(_ original: LIBSSH2_SFTP_ATTRIBUTES, to temporary: OpaquePointer) throws -> Bool {
        guard original.flags & UInt(LIBSSH2_SFTP_ATTR_UIDGID) != 0 else { return false }
        do {
            // OpenSSH applies a new mode even when it refuses the new owner. That could let
            // the wrong group read the file, so only copy the mode once the owner is right.
            if try !hasSameOwner(original, attributes(temporary)) {
                var owner = LIBSSH2_SFTP_ATTRIBUTES()
                owner.flags = UInt(LIBSSH2_SFTP_ATTR_UIDGID)
                owner.uid = original.uid; owner.gid = original.gid
                try setAttributes(&owner, of: temporary)
                guard try hasSameOwner(original, attributes(temporary)) else { return false }
            }
            var mode = LIBSSH2_SFTP_ATTRIBUTES()
            mode.flags = UInt(LIBSSH2_SFTP_ATTR_PERMISSIONS)
            mode.permissions = original.permissions & 0o7777
            try setAttributes(&mode, of: temporary)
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
