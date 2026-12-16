import Foundation

/// Owned by one job, called only on WebTerminalProject's file queue.
/// Never replace a working snapshot with an incomplete upload.
final class WebTerminalCache {
    private let fm = FileManager.default
    private let base: URL
    private let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private var upload: (target: URL, total: Int, offset: Int, file: FileHandle)?

    init(base: URL) { self.base = base }

    deinit {
        if let upload {
            try? upload.file.close()
            try? fm.removeItem(at: temporary)
        }
    }

    func handle(_ action: String, _ request: LocalHTTPRequest) throws -> Data {
        guard ["cache", "packages", "manifest"].contains(action) else { throw LocalHTTPError(404) }
        let target = base.appendingPathExtension(action)
        if request.method == "GET" {
            guard fm.fileExists(atPath: target.path) else { throw LocalHTTPError(404) }
            return try Data(contentsOf: target, options: .mappedIfSafe)
        }
        guard request.method == "POST",
              let total = Int(request.headers["x-acode-size"] ?? ""),
              let offset = Int(request.headers["x-acode-offset"] ?? ""),
              (0...256 * 1024 * 1024).contains(total), offset >= 0,
              offset <= total - request.body.count, request.body.count <= 4 * 1024 * 1024 else {
            throw LocalHTTPError(413)
        }
        if offset == 0 {
            guard upload == nil else { throw LocalHTTPError(409) }
            if total == 0 {
                if fm.fileExists(atPath: target.path) { try fm.removeItem(at: target) }
                return Data()
            }
            var directory = base.deletingLastPathComponent()
            try fm.createDirectory(at: directory, withIntermediateDirectories: true)
            var flags = URLResourceValues()
            flags.isExcludedFromBackup = true
            try directory.setResourceValues(flags)
            guard fm.createFile(atPath: temporary.path, contents: nil) else { throw LocalHTTPError(500) }
            upload = (target, total, 0, try FileHandle(forWritingTo: temporary))
        }
        guard let current = upload, current.total == total, current.offset == offset,
              current.target == target, !request.body.isEmpty else { throw LocalHTTPError(409) }
        try current.file.write(contentsOf: request.body)
        upload?.offset += request.body.count
        if upload?.offset == total {
            try current.file.close()
            guard rename(temporary.path, target.path) == 0 else { throw LocalHTTPError(500) }
            upload = nil
        }
        return Data()
    }
}
