import Network
import WebKit
import XCTest
@testable import runner

final class PreviewServerLifecycleTests: XCTestCase {
    func testResetWaitsForCancellationBeforeReusingPort() throws {
        try checkRestart { service, _ in service.reset() }
    }

    func testFailureAfterReadyRequiresANewListener() throws {
        try checkRestart { _, listener in listener.stateUpdateHandler?(.failed(.posix(.ENETDOWN))) }
    }

    @MainActor
    func testFailedStartThenSamePortRetryAndStopAfterListenerDeath() async throws {
        let replies = WKWebView()
        _ = try await replies.evaluateJavaScript("""
            window.replies = [];
            window.iOS = {callback: reply => replies.push(reply)};
            true
            """)
        let queue = DispatchQueue(label: "preview.retry.test")
        var listeners: [TestHTTPListener] = []
        let service = ServerService(bridge: Bridge(), queue: queue) { parameters in
            XCTAssertEqual(parameters.requiredLocalEndpoint, .hostPort(host: "127.0.0.1", port: 8158))
            let listener = TestHTTPListener(initialState: listeners.isEmpty ? .failed(.posix(.EADDRINUSE)) : .ready)
            listeners.append(listener)
            return listener
        }
        service.exec(action: "start", args: [8158], callback: Callback(id: 1, webView: replies))
        service.exec(action: "start", args: [8158], callback: Callback(id: 2, webView: replies))
        try queue.sync {
            XCTAssertEqual(listeners.count, 1)
            let failed = try XCTUnwrap(listeners.first)
            XCTAssertTrue(failed.cancelled)
            failed.stateUpdateHandler?(.cancelled)
            XCTAssertEqual(listeners.count, 2)
            listeners.last?.stateUpdateHandler?(.failed(.posix(.ENETDOWN)))
        }
        service.exec(action: "stop", args: [8158], callback: Callback(id: 3, webView: replies))
        queue.sync { listeners.last?.stateUpdateHandler?(.cancelled) }
        await withCheckedContinuation { done in DispatchQueue.main.async { done.resume() } }
        let results = try await replies.evaluateJavaScript("window.replies") as? [[String: Any]]
        XCTAssertEqual(results?.compactMap { $0["id"] as? Int }, [1, 2, 3])
        XCTAssertEqual(results?.compactMap { $0["status"] as? Int }, [9, 1, 1])
        queue.sync { XCTAssertEqual(listeners.count, 2, "Restarted after it was stopped") }
    }

    func testServerListensAgainAfterASuspensionOrALateFailure() throws {
        let queue = DispatchQueue(label: "preview.resume.test")
        let notifications = NotificationCenter()
        var listeners: [TestHTTPListener] = []
        let service = ServerService(bridge: Bridge(), queue: queue, notifications: notifications) { _ in
            let listener = TestHTTPListener()
            listeners.append(listener)
            return listener
        }
        service.exec(action: "start", args: [8158], callback: Callback(id: 1, webView: nil))
        queue.sync {}
        notifications.post(name: BackgroundSession.didResume, object: nil)
        // The restart is queued from the queue itself
        queue.sync {}
        try queue.sync {
            XCTAssertEqual(listeners.count, 1, "Rebound before cancellation")
            let first = try XCTUnwrap(listeners.first)
            XCTAssertTrue(first.cancelled)
            first.stateUpdateHandler?(.cancelled)
            XCTAssertEqual(listeners.count, 2)
            listeners[1].stateUpdateHandler?(.failed(.posix(.ENETDOWN)))
            listeners[1].stateUpdateHandler?(.cancelled)
            XCTAssertEqual(listeners.count, 3)
        }
        service.reset()
        queue.sync { listeners[2].stateUpdateHandler?(.cancelled) }
        notifications.post(name: BackgroundSession.didResume, object: nil)
        queue.sync { XCTAssertEqual(listeners.count, 3, "Restarted after a reset") }
    }

    private func checkRestart(after interrupt: (ServerService, TestHTTPListener) -> Void) throws {
        let queue = DispatchQueue(label: "preview.lifecycle.test")
        var listeners: [TestHTTPListener] = []
        let service = ServerService(bridge: Bridge(), queue: queue) { parameters in
            XCTAssertEqual(parameters.requiredLocalEndpoint, .hostPort(host: "127.0.0.1", port: 8158))
            let listener = TestHTTPListener()
            listeners.append(listener)
            return listener
        }
        let callback = Callback(id: 1, webView: nil)
        service.exec(action: "start", args: [8158], callback: callback)
        try queue.sync { interrupt(service, try XCTUnwrap(listeners.first)) }
        service.exec(action: "start", args: [8158], callback: callback)
        try queue.sync {
            XCTAssertEqual(listeners.count, 1, "Rebound before cancellation")
            let first = try XCTUnwrap(listeners.first)
            XCTAssertTrue(first.cancelled)
            first.stateUpdateHandler?(.cancelled)
            XCTAssertEqual(listeners.count, 2, "Reused a dead listener")
        }
    }
}

final class TestHTTPListener: LocalHTTPListener {
    let port: NWEndpoint.Port?
    let initialState: NWListener.State
    var newConnectionHandler: (@Sendable (NWConnection) -> Void)?
    var stateUpdateHandler: (@Sendable (NWListener.State) -> Void)?
    var cancelled = false

    init(port: NWEndpoint.Port = 8158, initialState: NWListener.State = .ready) {
        self.port = port
        self.initialState = initialState
    }

    func start(queue: DispatchQueue) { stateUpdateHandler?(initialState) }
    func cancel() { cancelled = true }
}
