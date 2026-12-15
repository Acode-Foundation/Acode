import Network
import XCTest
@testable import runner

final class TerminalExitTests: XCTestCase {
    private let queue = DispatchQueue(label: "terminal.exit.test")

    func testLateAttachKeepsEachExitAcrossQueriesAndListenerStartup() async throws {
        let sessions = Dictionary(uniqueKeysWithValues: (Int32(100)...358).map { ($0, TerminalSession(queue: queue)) })
        var listener: NWListener?
        let server = TerminalServer(queue: queue, sessions: sessions) { parameters in
            parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
            let current = try NWListener(using: parameters)
            listener = current
            return current
        }
        defer { server.stop(); queue.sync {} }

        sessions[100]?.receive(Data("before exit".utf8))
        for pid in Int32(100)...355 { sessions[pid]?.finish(pid % 128) }
        XCTAssertEqual(server.sessionIDs.sorted(), ["356", "357", "358"])
        sessions[356]?.finish(0)
        XCTAssertEqual(server.sessionIDs.sorted(), ["357", "358"])

        try await start(server)
        let port = try queue.sync { try XCTUnwrap(listener?.port?.rawValue) }
        sessions[357]?.finish(7)
        XCTAssertEqual(server.sessionIDs, ["358"])
        let saved = ["357", "0357", "+357", "358", "999", "invalid"]
        XCTAssertEqual(server.restorableSessionIDs(saved), ["357", "358"])
        try await assertHTTP(403, pid: 357, port: port, origin: "http://localhost:8158")
        try await assertHTTP(400, pid: 357, port: port)
        XCTAssertEqual(server.restorableSessionIDs(["357"]), ["357"])
        try await assertHTTP(400, pid: 100, port: port)
        try await assertExit(100, code: 100, port: port)
        try await assertHTTP(404, pid: 100, port: port)
        server.terminateSession(101)
        try await assertHTTP(404, pid: 101, port: port)
        XCTAssertEqual(server.sessionIDs, ["358"])
        try await assertExit(356, code: 0, port: port)
        try await assertExit(357, code: 7, port: port)
        XCTAssertEqual(server.restorableSessionIDs(saved), ["358"])
        try await assertHTTP(404, pid: 357, port: port)
        try await assertExit(102, code: 102, port: port)

        server.stop()
        try await start(server)
        let restarted = try queue.sync { try XCTUnwrap(listener?.port?.rawValue) }
        XCTAssertTrue(server.sessionIDs.isEmpty)
        XCTAssertTrue(server.restorableSessionIDs(["103", "358"]).isEmpty)
        try await assertHTTP(404, pid: 103, port: restarted)
        try await assertHTTP(404, pid: 358, port: restarted)
    }

    func testExitReleasesSessionAndDeliversCodeOnlyOnce() {
        let registry = TerminalSessionRegistry()
        weak var released: TerminalSession?
        queue.sync {
            let session = TerminalSession(queue: queue)
            released = session
            registry.register(session, pid: 317)
            session.finish(17)
        }
        queue.sync {
            XCTAssertNil(released)
            XCTAssertEqual(registry.takeExit(317), 17)
            XCTAssertNil(registry.takeExit(317))
            XCTAssertFalse(registry.contains(317))
        }
    }

    func testCloseReuseAndStopInvalidatePendingAndLateExits() {
        let registry = TerminalSessionRegistry()
        let old = TerminalSession(queue: queue)
        let replacement = TerminalSession(queue: queue)
        let early = TerminalSession(queue: queue)
        early.finish(0)
        queue.sync {
            registry.register(early, pid: 300)
            XCTAssertEqual(registry.takeExit(300), 0)
            registry.register(old, pid: 301)
            old.finish(1)
            registry.register(replacement, pid: 301)
            for pid in Int32(302)...304 {
                let session = TerminalSession(queue: queue)
                registry.register(session, pid: pid)
                session.finish(2)
            }
        }
        queue.sync {
            XCTAssertTrue(registry.live[301] === replacement)
            XCTAssertNil(registry.takeExit(301))
            XCTAssertNil(registry.remove(302))
            XCTAssertNil(registry.takeExit(302))
            let reused = TerminalSession(queue: queue)
            registry.register(reused, pid: 303)
            XCTAssertTrue(registry.live[303] === reused)
            XCTAssertNil(registry.takeExit(303), "A reused PID must not inherit a pending exit")
            XCTAssertTrue(registry.contains(304))
            let closed = TerminalSession(queue: queue)
            registry.register(closed, pid: 305)
            closed.finish(9)
            XCTAssertTrue(registry.remove(305) === closed)
        }
        queue.sync {
            XCTAssertFalse(registry.contains(305))
            replacement.finish(3)
            registry.removeAll()
        }
        queue.sync {
            XCTAssertFalse(registry.contains(301))
            XCTAssertFalse(registry.contains(304))
        }
    }

    private func start(_ server: TerminalServer) async throws {
        let ready = expectation(description: "Terminal listener ready")
        server.start(shell: "bash") { error in
            XCTAssertNil(error)
            ready.fulfill()
        }
        await fulfillment(of: [ready], timeout: 5)
    }

    // A plain GET distinguishes a missing PID (404) from a pending upgrade (400)
    // without consuming the exit code.
    private func assertHTTP(_ status: Int, pid: Int32, port: UInt16, origin: String? = nil) async throws {
        let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/terminals/\(pid)"))
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
        request.setValue(origin, forHTTPHeaderField: "Origin")
        let (_, response) = try await URLSession.shared.data(for: request)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, status)
    }

    private func assertExit(_ pid: Int32, code: Int, port: UInt16) async throws {
        let url = try XCTUnwrap(URL(string: "ws://127.0.0.1:\(port)/terminals/\(pid)"))
        let socket = URLSession.shared.webSocketTask(with: url)
        socket.resume()
        defer { socket.cancel() }
        queue.asyncAfter(deadline: .now() + 5) { [weak socket] in socket?.cancel() }
        guard case .string(let text) = try await socket.receive() else { return XCTFail("Expected exit frame") }
        let message = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
        XCTAssertEqual(message["type"] as? String, "exit")
        XCTAssertEqual((message["data"] as? [String: Any])?["exit_code"] as? Int, code)
    }
}
