import XCTest
@testable import runner

final class WebTerminalNetworkTests: XCTestCase {
    func testInterruptedSnapshotDoesNotReplaceInstalledPackages() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let base = directory.appendingPathComponent("project")
        let cache = WebTerminalCache(base: base)
        let get = LocalHTTPRequest(method: "GET", target: "/", headers: [:], body: Data())
        func write(_ bytes: String, at offset: Int, to destination: WebTerminalCache) throws {
            let request = LocalHTTPRequest(method: "POST", target: "/", headers: [
                "x-acode-size": "6", "x-acode-offset": String(offset)
            ], body: Data(bytes.utf8))
            _ = try destination.handle("packages", request)
        }
        try write("before", at: 0, to: cache)
        try write("par", at: 0, to: WebTerminalCache(base: base))
        try write("new", at: 0, to: cache)
        XCTAssertThrowsError(try write("bad", at: 2, to: cache))
        XCTAssertEqual(try cache.handle("packages", get), Data("before".utf8))
        try write("est", at: 3, to: cache)
        XCTAssertEqual(try cache.handle("packages", get), Data("newest".utf8))
    }

    func testPackageFetchesOutliveTheConcurrentConnectionLimit() async throws {
        let queue = DispatchQueue(label: "test.web-terminal.connections")
        let server = try LocalHTTPServer(port: 0, queue: queue)
        server.onRequest = { _, client in client.respond(status: 204) }
        defer { queue.sync { server.stop() } }
        let port = try await start(server)
        let session = URLSession(configuration: .ephemeral)
        defer { session.invalidateAndCancel() }
        // LocalHTTPConnection closes after each response, so these use 72 sequential TCP connections.
        for index in 0..<72 {
            let url = URL(string: "http://127.0.0.1:\(port)/\(index)")!
            let (_, response) = try await session.data(for: URLRequest(url: url, timeoutInterval: 5))
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
        }
    }

    func testRelayCanAcceptAndDialThroughTheSameSessionWithoutReachingControlPorts() async throws {
        let queue = DispatchQueue(label: "test.web-terminal.network")
        let server = try LocalHTTPServer(port: 0, queue: queue)
        let relay = WebTerminalNetwork(queue: queue)
        let token = "/" + UUID().uuidString
        server.onRequest = { request, client in
            guard request.target == token, let socket = LocalWebSocket.accept(request, client: client) else {
                client.respond(status: 403); return
            }
            relay.attach(socket)
        }
        let port = try await start(server)
        queue.sync { relay.controlPort = UInt16(port) }
        defer { queue.sync { relay.stop(); server.stop() } }

        let task = URLSession.shared.webSocketTask(with: URL(string: "ws://127.0.0.1:\(port)\(token)")!)
        task.resume()
        defer { task.cancel(with: .normalClosure, reason: nil) }
        let deadline = DispatchWorkItem { task.cancel() }
        queue.asyncAfter(deadline: .now() + 10, execute: deadline)
        defer { deadline.cancel() }

        // Vivari netRelay LISTEN with port zero asks for an ephemeral listener.
        try await task.send(.data(Data([16, 0, 0, 0, 0, 0, 0, 1])))
        let binding = try await packet(task)
        XCTAssertEqual(Array(binding.prefix(8)), [18, 0, 0, 0, 0, 0, 0, 1])
        let host = Data("host.vivari.internal".utf8)
        try await task.send(.data(Data([1, 1, 0, 0, 0, 1]) + binding.suffix(2) + host))
        let first = try await packet(task)
        let second = try await packet(task)
        let accepted = first.first == 19 ? first : second
        XCTAssertEqual(Set([first.first, second.first]), [19, 21])
        let inboundID = accepted.dropFirst().prefix(4)
        let bytes = Data([0, 127, 128, 255])
        try await task.send(.data(Data([2, 1, 0, 0, 0]) + bytes))
        let incoming = try await packet(task)
        XCTAssertEqual(incoming, Data([2]) + inboundID + bytes)
        try await task.send(.data(Data([2]) + inboundID + bytes))
        let reply = try await packet(task)
        XCTAssertEqual(reply, Data([2, 1, 0, 0, 0]) + bytes)
        for reserved in [port, 8767] {
            let address = Data([UInt8(reserved & 255), UInt8(reserved >> 8)])
            try await task.send(.data(Data([1, 2, 0, 0, 0, 1]) + address + host))
            let denied = try await packet(task)
            XCTAssertEqual(denied, Data([4, 2, 0, 0, 0, 3]) + Data("ECONNREFUSED".utf8))
        }
    }

    func testHTTPRedirectStripsCredentialsAndIsolatesRemoteHeaders() async throws {
        let queue = DispatchQueue(label: "test.web-terminal.fetch")
        let control = try LocalHTTPServer(port: 0, queue: queue)
        let source = try LocalHTTPServer(port: 0, queue: queue)
        let target = try LocalHTTPServer(port: 0, queue: queue)
        let http = WebTerminalHTTP(queue: queue)
        let token = "/" + UUID().uuidString
        defer { queue.sync { http.stop(); control.stop(); source.stop(); target.stop() } }
        target.onRequest = { request, client in
            XCTAssertNil(request.headers["x-api-key"])
            XCTAssertNil(request.headers["cookie"])
            XCTAssertNil(request.headers["authorization"])
            client.respond(status: 201, headers: ["Set-Cookie": "remote=yes"], body: Data([0, 128, 255]))
        }
        let destination = try await start(target)
        source.onRequest = { request, client in
            XCTAssertEqual(request.headers["x-api-key"], "fixture")
            client.respond(status: 302, headers: ["Location": "http://127.0.0.1:\(destination)/landing"])
        }
        let origin = try await start(source)
        control.onRequest = { request, client in
            guard request.target == token else { client.respond(status: 403); return }
            http.fetch(request, client)
        }
        let port = try await start(control)
        queue.sync { http.controlPort = UInt16(port) }
        var request = URLRequest(url: URL(string: "http://127.0.0.1:\(port)\(token)")!, timeoutInterval: 10)
        request.httpMethod = "POST"
        let spec: [String: Any] = ["url": "http://127.0.0.1:\(origin)/start", "method": "GET",
                                   "headers": ["x-api-key": "fixture", "cookie": "test=yes", "authorization": "Bearer test"]]
        let json = try JSONSerialization.data(withJSONObject: spec)
        request.setValue(String(decoding: json, as: UTF8.self).addingPercentEncoding(withAllowedCharacters: .alphanumerics),
                         forHTTPHeaderField: "X-Acode-Request")
        let (bytes, response) = try await URLSession.shared.data(for: request)
        let result = try XCTUnwrap(response as? HTTPURLResponse)
        XCTAssertEqual(result.statusCode, 200)
        XCTAssertNil(result.value(forHTTPHeaderField: "Set-Cookie"))
        XCTAssertEqual(bytes, Data([0, 128, 255]))
        let header = try XCTUnwrap(result.value(forHTTPHeaderField: "X-Acode-Response")?.removingPercentEncoding)
        let metadata = try JSONSerialization.jsonObject(with: Data(header.utf8)) as? [String: Any]
        XCTAssertEqual(metadata?["status"] as? Int, 201)
    }

    func testLookupsPastTheThreadCapWaitInsteadOfFailing() async throws {
        let queue = DispatchQueue(label: "test.web-terminal.dns")
        let control = try LocalHTTPServer(port: 0, queue: queue)
        // A slow resolver keeps all eight slots busy while the rest arrive.
        let http = WebTerminalHTTP(queue: queue) { _ in
            Thread.sleep(forTimeInterval: 0.3)
            return [["address": "127.0.0.1", "family": 4]]
        }
        defer { queue.sync { http.stop(); control.stop() } }
        control.onRequest = { request, client in http.lookup(request, client) }
        let port = try await start(control)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpMaximumConnectionsPerHost = 12
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel() }
        let statuses = try await withThrowingTaskGroup(of: Int.self) { group in
            for _ in 0..<12 {
                group.addTask {
                    var request = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/dns")!, timeoutInterval: 10)
                    request.httpMethod = "POST"
                    request.httpBody = Data("registry.npmjs.org".utf8)
                    let (_, response) = try await session.data(for: request)
                    return (response as? HTTPURLResponse)?.statusCode ?? 0
                }
            }
            return try await group.reduce(into: []) { $0.append($1) }
        }
        XCTAssertEqual(statuses, Array(repeating: 200, count: 12))
    }

    private func start(_ server: LocalHTTPServer) async throws -> Int {
        try await withCheckedThrowingContinuation { continuation in
            server.start { continuation.resume(with: $0) }
        }
    }

    private func packet(_ task: URLSessionWebSocketTask) async throws -> Data {
        guard case .data(let bytes) = try await task.receive() else { throw URLError(.cannotDecodeRawData) }
        return bytes
    }
}
