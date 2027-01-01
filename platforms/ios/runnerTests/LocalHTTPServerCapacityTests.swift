import Network
import UIKit
import XCTest
@testable import runner

final class LocalHTTPServerCapacityTests: XCTestCase {
    private let queue = DispatchQueue(label: "http.capacity.test")
    private var listeners: [NWListener] = []
    private var port = NWEndpoint.Port.any

    func testSequentialRequestsKeepServingUntilForegroundReplacement() async throws {
        let notifications = NotificationCenter()
        let server = TerminalServer(queue: queue, notifications: notifications, makeListener: makeListener)
        defer { server.stop(); queue.sync {} }
        let original = try await start(server)

        for index in 1...150 {
            try await checkResponse(original, "/status?request=\(index)", "OK")
        }
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(queue.sync { listeners.count }, 1)

        notifications.post(name: BackgroundSession.didResume, object: nil)
        let replacement = try await start(server, shell: "sh")
        XCTAssertEqual(replacement, original)
        XCTAssertEqual(queue.sync { listeners.count }, 2)
        XCTAssertEqual(queue.sync { server.shell }, "bash")
        try await checkResponse(replacement, "/status", "OK")
    }

    func testWebSocketAndPendingExitSurviveMoreThan64Connections() async throws {
        let live = TerminalSession(queue: queue)
        let detached = TerminalSession(queue: queue)
        let server = TerminalServer(queue: queue, sessions: [41: live, 42: detached], makeListener: makeListener)
        defer { server.stop(); queue.sync {} }
        let port = try await start(server)
        detached.finish(7)
        live.receive(Data("before".utf8))
        let original = try connect(port, pid: 41)
        defer { original.cancel() }
        try await checkOutput(original, "before")

        for index in 1...65 {
            try await checkResponse(port, "/status?request=\(index)", "OK")
        }
        live.receive(Data("after".utf8))
        try await checkOutput(original, "after")
        let reattached = try connect(port, pid: 41)
        defer { reattached.cancel() }
        try await checkOutput(reattached, "beforeafter")
        let exit = try connect(port, pid: 42)
        defer { exit.cancel() }
        guard case .string(let text) = try await exit.receive() else { return XCTFail("Expected exit frame") }
        let frame = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        XCTAssertEqual(frame["type"] as? String, "exit")
        XCTAssertEqual((frame["data"] as? [String: Any])?["exit_code"] as? Int, 7)
        XCTAssertEqual(server.sessionIDs, ["41"])
        XCTAssertEqual(queue.sync { listeners.count }, 1)
    }

    func testBackgroundRefusesNewRequestsButKeepsOpenTerminals() async throws {
        let live = TerminalSession(queue: queue)
        let server = TerminalServer(queue: queue, sessions: [41: live], makeListener: makeListener)
        defer { server.stop(); queue.sync {} }
        let port = try await start(server)
        live.receive(Data("before".utf8))
        let open = try connect(port, pid: 41)
        defer { open.cancel() }
        try await checkOutput(open, "before")

        server.setUnattended(true)
        let refusal = #"{"error":"Acode is in the background"}"#
        try await checkResponse(port, "/status", refusal, status: 503)
        try await checkResponse(port, "/execute-command", refusal, status: 503, body: #"{"command":"true"}"#)
        try await checkResponse(port, "/terminals", refusal, status: 503, body: #"{"cols":80,"rows":24}"#)
        let intruder = try connect(port, pid: 41)
        defer { intruder.cancel() }
        do {
            _ = try await intruder.receive()
            XCTFail("Attached to an open terminal in the background")
        } catch {
            XCTAssertEqual((intruder.response as? HTTPURLResponse)?.statusCode, 503)
        }
        live.receive(Data("after".utf8))
        try await checkOutput(open, "after")

        server.setUnattended(false)
        try await checkResponse(port, "/status", "OK")
    }

    func testSaturationRejectsOverflowAndReusesReleasedSlot() async throws {
        let server = try LocalHTTPServer(port: 0, queue: queue)
        defer { queue.sync { server.stop() } }
        let full = expectation(description: "64 requests reached the handler")
        full.expectedFulfillmentCount = 64
        var held: [LocalHTTPConnection] = []
        var closed = 0
        server.onRequest = { request, client in
            guard request.target == "/hold" else {
                XCTAssertEqual(request.target, "/available", "Admitted a 65th simultaneous client")
                client.respond(status: 200, body: Data("available".utf8))
                return
            }
            let cleanup = client.onClose
            client.onClose = { cleanup?(); closed += 1 }
            held.append(client)
            full.fulfill()
        }
        let ready = expectation(description: "HTTP listener ready")
        var started: Result<Int, Error>?
        queue.sync { server.start { started = $0; ready.fulfill() } }
        await fulfillment(of: [ready], timeout: 5)
        let bound = try XCTUnwrap(queue.sync { started }).get()
        let port = try XCTUnwrap(NWEndpoint.Port(rawValue: UInt16(bound)))

        // Bypass URLSession's per-host pool so all 64 requests really stay in flight.
        func request(_ path: String) -> NWConnection {
            let connection = NWConnection(host: "127.0.0.1", port: port, using: .tcp)
            connection.start(queue: queue)
            let data = Data("GET /\(path) HTTP/1.1\r\nHost: localhost\r\n\r\n".utf8)
            connection.send(content: data, completion: .idempotent)
            return connection
        }
        let clients = (0..<64).map { _ in request("hold") }
        defer { for client in clients { client.cancel() } }
        await fulfillment(of: [full], timeout: 5)
        XCTAssertEqual(queue.sync { held.count }, 64)
        XCTAssertEqual(queue.sync { closed }, 0)

        let rejected = expectation(description: "Overflow connection was closed")
        let overflow = request("overflow")
        defer { overflow.cancel() }
        overflow.receive(minimumIncompleteLength: 1, maximumLength: 1) { bytes, _, complete, error in
            XCTAssertTrue(bytes?.isEmpty ?? true)
            XCTAssertTrue((complete && error == nil) || error == .posix(.ECONNRESET), "Unexpected error: \(String(describing: error))")
            rejected.fulfill()
        }
        await fulfillment(of: [rejected], timeout: 3)
        queue.sync { held.first?.cancel() }
        XCTAssertEqual(queue.sync { closed }, 1)
        try await checkResponse(port.rawValue, "/available", "available")

        let stopped = expectation(description: "Listener cancellation completed")
        queue.sync { server.stop { stopped.fulfill() } }
        await fulfillment(of: [stopped], timeout: 3)
        XCTAssertEqual(queue.sync { closed }, 64)
    }

    // Start on an ephemeral loopback port, then require recovery on that same port.
    private func makeListener(_ parameters: NWParameters) throws -> LocalHTTPListener {
        XCTAssertEqual(parameters.requiredLocalEndpoint, .hostPort(host: "127.0.0.1", port: 8767))
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
        let listener = try NWListener(using: parameters)
        listeners.append(listener)
        return listener
    }

    private func start(_ server: TerminalServer, shell: String = "bash") async throws -> UInt16 {
        let ready = expectation(description: "Terminal listener ready")
        server.start(shell: shell) { error in
            XCTAssertNil(error)
            ready.fulfill()
        }
        await fulfillment(of: [ready], timeout: 5)
        return try queue.sync {
            port = try XCTUnwrap(listeners.last?.port)
            return port.rawValue
        }
    }

    private func checkResponse(_ port: UInt16, _ path: String, _ expected: String,
                               status: Int = 200, body: String? = nil) async throws {
        let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)\(path)"))
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = Data(body.utf8)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let http = try XCTUnwrap(response as? HTTPURLResponse)
        XCTAssertEqual(http.statusCode, status, path)
        XCTAssertEqual(http.value(forHTTPHeaderField: "Connection"), "close", path)
        XCTAssertEqual(String(decoding: data, as: UTF8.self), expected, path)
    }

    private func connect(_ port: UInt16, pid: Int) throws -> URLSessionWebSocketTask {
        let url = try XCTUnwrap(URL(string: "ws://127.0.0.1:\(port)/terminals/\(pid)"))
        let socket = URLSession.shared.webSocketTask(with: url)
        socket.resume()
        queue.asyncAfter(deadline: .now() + 10) { [weak socket] in socket?.cancel() }
        return socket
    }

    private func checkOutput(_ socket: URLSessionWebSocketTask, _ expected: String) async throws {
        guard case .data(let data) = try await socket.receive() else { return XCTFail("Expected terminal output") }
        XCTAssertEqual(String(decoding: data, as: UTF8.self), expected)
    }
}
