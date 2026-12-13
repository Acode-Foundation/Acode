import Foundation
import Network

/// The client stays in the shell's foreground process group. A closed socket is
/// a cancelled job, whereas an explicit zero-length input frame is stdin EOF.
final class WebTerminalJob {
    let id = UUID().uuidString
    let project: WebTerminalProject
    private let connection: NWConnection
    private var input = Data()
    private var pendingInput = 0
    private let message: [String: Any]
    private var finished = false
    private var cancelling = false
    var notify: (([String: Any]) -> Void)?
    var onFinish: (() -> Void)?

    init?(_ request: LocalHTTPRequest, client: LocalHTTPConnection) {
        guard let count = Int(request.headers["x-argc"] ?? ""), count > 0, count < 65536,
              request.body.count <= 256 * 1024, request.body.last == 0 else { return nil }
        let fields = request.body.dropLast().split(separator: 0, omittingEmptySubsequences: false)
            .map { String(decoding: $0, as: UTF8.self) }
        guard fields.count > count, ["node", "npm", "npx"].contains(fields[1]),
              let project = WebTerminalProject(directory: fields[0]),
              let socket = client.upgrade(headers: ["Connection": "Upgrade", "Upgrade": "acode-terminal"]) else { return nil }
        self.project = project
        connection = socket
        var env = [String: String]()
        let reserved = ["HOME", "PWD", "OLDPWD", "PATH", "SHELL", "PREFIX", "NPM_CONFIG_GLOBALCONFIG", "ACODE_WEB_KEY", "ACODE_WEB_PORT", "ACODE_WEB_FOLDERS"]
        for field in fields.dropFirst(count + 1) {
            guard let equals = field.firstIndex(of: "=") else { continue }
            let key = String(field[..<equals])
            if !reserved.contains(key), !key.hasPrefix("BASH_FUNC_") { env[key] = String(field[field.index(after: equals)...]) }
        }
        message = ["type": "spawn", "id": id, "command": fields[1], "args": Array(fields.dropFirst(2).prefix(count - 1)),
                   "env": env, "project": project.key, "cwd": project.directory]
    }

    func start() {
        notify?(message)
        read()
    }

    func write(_ text: String, stream: UInt8, completion: @escaping () -> Void = {}) {
        let bytes = Data(text.utf8)
        guard !finished, !cancelling, stream == 1 || stream == 2 else { return }
        var frame = header(stream: stream, value: UInt32(bytes.count))
        frame.append(bytes)
        connection.send(content: frame, completion: .contentProcessed { [weak self] error in
            if error != nil { self?.close() } else { completion() }
        })
    }

    func close(_ code: Int? = nil) {
        guard !finished else { return }
        if code == nil {
            guard !cancelling else { return }
            // Retain this job's sync capability until the VM has flushed its last edits.
            cancelling = true
            connection.cancel()
            notify?(["type": "cancel", "id": id])
            return
        }
        finished = true
        if let code, !cancelling {
            let frame = header(stream: 3, value: UInt32(clamping: code < 0 ? 130 : code))
            connection.send(content: frame, completion: .contentProcessed { [connection] _ in connection.cancel() })
        }
        onFinish?()
    }

    private func header(stream: UInt8, value: UInt32) -> Data {
        var data = Data([stream])
        withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
        return data
    }

    // Apply socket backpressure if a pipe fills before the VM starts reading.
    func inputConsumed() {
        guard pendingInput > 0, !finished, !cancelling else { return }
        pendingInput -= 1
        if pendingInput == 0 { read() }
    }

    private func read() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 32768) { [weak self] bytes, _, done, error in
            guard let self, !finished else { return }
            if let bytes { input.append(bytes) }
            while input.count >= 4 {
                let size = Int(input.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self).littleEndian })
                guard size <= 16384 else { close(); return }
                guard input.count >= size + 4 else { break }
                let body = input.dropFirst(4).prefix(size)
                pendingInput += 1
                notify?(["type": "input", "id": id, "data": body.base64EncodedString()])
                input.removeFirst(size + 4)
            }
            if done || error != nil { close() } else if pendingInput == 0 { read() }
        }
    }
}
