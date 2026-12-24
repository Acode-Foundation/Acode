import CryptoKit
import Foundation

/// Only a working directory under a shared mount is mirrored. Never enumerate
/// Alpine's backing store, the user's home, or Linux native dependencies.
struct WebTerminalProject {
    private static let ignored = [".git", "node_modules", ".next", ".vite", ".cache", ".npm"]
    private static let maximumFile = 12 * 1024 * 1024
    private static let io = DispatchQueue(label: "app.acode.web-terminal.files", qos: .userInitiated)
    let key: String
    let directory: String
    private let root: URL?
    private let cache: WebTerminalCache

    static var sharedFolders: [String: URL] {
        AppFiles.shared.allRoots().filter { !["application", "files", "cache", "temporary"].contains($0.key) }
    }

    init?(directory: String) {
        let parts = directory.split(separator: "/")
        guard directory.first == "/", let mount = parts.first, !parts.contains(".."), !parts.contains(".") else { return nil }
        let identity: String
        if ["public", "root", "home"].contains(mount) {
            let relative = parts.dropFirst().joined(separator: "/")
            let base = AppFiles.shared.data.appendingPathComponent("public").resolvingSymlinksInPath()
            let folder = base.appendingPathComponent(relative).standardizedFileURL
            guard folder.resolvingSymlinksInPath().path == folder.path else { return nil }
            root = relative.isEmpty ? nil : folder
            identity = "public/" + relative
            self.directory = relative.isEmpty ? "/tmp/acode-shell" : "/" + identity
        } else {
            guard let folder = try? AppFiles.shared.resolve(directory),
                  let (id, base) = Self.sharedFolders.first(where: { name, url in
                      let path = url.resolvingSymlinksInPath().path
                      return folder.path.hasPrefix(path + "/") || (name != "persistent" && folder.path == path)
                  }) else { return nil }
            root = folder
            identity = id + String(folder.path.dropFirst(base.resolvingSymlinksInPath().path.count))
            self.directory = directory
        }
        // A new directory at an old path must not inherit its predecessor's dependencies.
        let created = (try? root?.resourceValues(forKeys: [.creationDateKey]).creationDate?.timeIntervalSince1970) ?? 0
        key = SHA256.hash(data: Data("\(identity):\(created)".utf8)).map { String(format: "%02x", $0) }.joined()
        cache = WebTerminalCache(base: AppFiles.shared.data.deletingLastPathComponent()
            .appendingPathComponent("WebTerminal/1.14.0/\(key)"))
    }

    func handle(_ action: String, _ request: LocalHTTPRequest, _ client: LocalHTTPConnection, queue: DispatchQueue) {
        Self.io.async {
            do {
                let result = try perform(action, request)
                queue.async { client.respond(status: 200, headers: ["Cache-Control": "no-store"], body: result) }
            } catch {
                let status = (error as? LocalHTTPError)?.status ?? 500
                queue.async { client.respond(status: status) }
            }
        }
    }

    private func perform(_ action: String, _ request: LocalHTTPRequest) throws -> Data {
        let fm = FileManager.default
        if action != "sync" { return try cache.handle(action, request) }
        guard request.method == "POST",
              let json = try JSONSerialization.jsonObject(with: request.body) as? [String: Any],
              let revisions = json["versions"] as? [String: String],
              let writes = json["writes"] as? [String: String] else { throw LocalHTTPError(400) }
        let created = json["mkdir"] as? [String] ?? []
        let removed = json["rmdir"] as? [String] ?? []
        guard created.count + removed.count <= 16000 else { throw LocalHTTPError(413) }
        var versions = [String: String]()
        var files = [String: String]()
        var directories = [String]()
        if let root {
            guard root.resolvingSymlinksInPath().path == root.path, fm.fileExists(atPath: root.path) else {
                throw LocalHTTPError(409)
            }
            let applied = try apply(writes, under: root, revisions: revisions)
            try applyFolders(created: created, removed: removed, under: root)
            let props: Set<URLResourceKey> = [.isSymbolicLinkKey, .isRegularFileKey, .isDirectoryKey, .fileSizeKey, .contentModificationDateKey]
            guard let enumerator = fm.enumerator(at: root, includingPropertiesForKeys: Array(props)) else { throw LocalHTTPError(404) }
            var total = 0
            for case let url as URL in enumerator {
                let info = try url.resourceValues(forKeys: props)
                if info.isSymbolicLink == true || Self.ignored.contains(url.lastPathComponent) {
                    enumerator.skipDescendants()
                    continue
                }
                // On device the enumerator reports /private/var while root is resolved to /var.
                let path = String(url.resolvingSymlinksInPath().path.dropFirst(root.path.count + 1))
                // The VM recreates folders that hold no files, such as an empty output directory.
                if info.isDirectory == true {
                    guard directories.count < 16000 else { throw LocalHTTPError(413) }
                    directories.append(path)
                    continue
                }
                guard info.isRegularFile == true else { continue }
                guard let version = try revision(url) else { continue }
                guard versions.count < 16000 else { throw LocalHTTPError(413) }
                versions[path] = version
                guard (applied[path] ?? revisions[path]) != version else { continue }
                total += info.fileSize ?? 0
                guard (info.fileSize ?? 0) <= Self.maximumFile, total <= 32 * 1024 * 1024 else { throw LocalHTTPError(413) }
                files[path] = try Data(contentsOf: destination(path, under: root)).base64EncodedString()
            }
        } else if !writes.isEmpty || !created.isEmpty || !removed.isEmpty {
            throw LocalHTTPError(403)
        }
        return try JSONSerialization.data(withJSONObject: ["versions": versions, "files": files, "directories": directories])
    }

    private func apply(_ writes: [String: String], under root: URL, revisions: [String: String]) throws -> [String: String] {
        var applied = [String: String]()
        for path in writes.keys {
            guard try revision(destination(path, under: root)) == revisions[path] else { throw LocalHTTPError(409) }
        }
        // A rename appears as a write and a deletion. Keep the original if the new file cannot be saved.
        for deleting in [false, true] {
            for (path, value) in writes where (value == "-") == deleting {
                let target = try destination(path, under: root)
                if !deleting {
                    try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                }
                try AppFiles.shared.coordinate(target, writing: true) { url in
                    guard try url.path == destination(path, under: root).path,
                          try revision(url) == revisions[path] else { throw LocalHTTPError(409) }
                    if deleting {
                        if revisions[path] != nil && unlink(url.path) != 0 { throw LocalHTTPError(409) }
                    } else {
                        guard let data = Data(base64Encoded: value), data.count <= Self.maximumFile else { throw LocalHTTPError(413) }
                        try data.write(to: url, options: .atomic)
                        applied[path] = try revision(url)
                    }
                }
            }
        }
        return applied
    }

    // Folders carry no revision. Remove one only while it is still empty, deepest first,
    // so files added outside the VM keep their folder.
    private func applyFolders(created: [String], removed: [String], under root: URL) throws {
        for path in created {
            try AppFiles.shared.coordinate(destination(path, under: root), writing: true) { url in
                do { try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true) }
                catch { throw LocalHTTPError(409) }
            }
        }
        for path in removed.sorted(by: >) {
            try AppFiles.shared.coordinate(destination(path, under: root), writing: true) { url in
                _ = rmdir(url.path)
            }
        }
    }

    private func destination(_ path: String, under root: URL) throws -> URL {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        guard !parts.isEmpty, !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." || Self.ignored.contains(String($0)) }),
              !path.utf8.contains(0) else { throw LocalHTTPError(403) }
        var url = root
        for part in parts {
            url.appendPathComponent(String(part))
            if let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
               attrs[.type] as? FileAttributeType == .typeSymbolicLink { throw LocalHTTPError(403) }
        }
        guard url.standardizedFileURL.path.hasPrefix(root.path + "/"),
              url.resolvingSymlinksInPath().path == url.path else { throw LocalHTTPError(403) }
        return url
    }

    private func revision(_ url: URL) throws -> String? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let info = try url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey])
        guard info.isRegularFile == true else { throw LocalHTTPError(409) }
        return "\(info.fileSize ?? 0)-\(info.contentModificationDate?.timeIntervalSince1970 ?? 0)"
    }
}
