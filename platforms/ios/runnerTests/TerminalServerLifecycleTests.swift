import Network
import UIKit
import XCTest
@testable import runner

final class TerminalServerLifecycleTests: XCTestCase {
    private let queue = DispatchQueue(label: "terminal.lifecycle.test")
    private let notifications = NotificationCenter()
    private var listeners: [TestHTTPListener] = []
    private var replies: [Error?] = []
    private lazy var server = TerminalServer(queue: queue, notifications: notifications) { [unowned self] parameters in
        XCTAssertEqual(parameters.requiredLocalEndpoint, .hostPort(host: "127.0.0.1", port: 8767))
        let listener = TestHTTPListener(port: 8767, initialState: .setup)
        listeners.append(listener)
        return listener
    }

    func testTerminateSessionOnlyRemovesRequestedPIDWhileListenerIsDown() {
        let offline = TerminalServer(queue: queue, sessions: [317: .init(queue: queue), 318: .init(queue: queue)])
        XCTAssertFalse(offline.isRunning)
        XCTAssertEqual(offline.sessionIDs.sorted(), ["317", "318"])

        offline.terminateSession(317)
        XCTAssertEqual(offline.sessionIDs, ["318"])
        offline.terminateSession(317)
        offline.terminateSession(999)
        XCTAssertEqual(offline.sessionIDs, ["318"])

        offline.terminateSession(318)
        XCTAssertTrue(offline.sessionIDs.isEmpty)
    }

    func testDetachedExitDropsOnlyTheFinishedPIDFromLiveSessions() {
        let detached = TerminalSession(queue: queue)
        let offline = TerminalServer(queue: queue, sessions: [317: detached, 318: .init(queue: queue)])
        XCTAssertEqual(offline.sessionIDs.sorted(), ["317", "318"])

        detached.finish(0)
        XCTAssertEqual(offline.sessionIDs, ["318"])
        offline.stop()
        XCTAssertTrue(offline.sessionIDs.isEmpty)
    }

    func testLateFailureQueuesStartsUntilReplacementIsReady() throws {
        start()
        try send(.ready)
        XCTAssertTrue(server.isRunning)
        try send(.failed(.posix(.ENETDOWN)))
        XCTAssertFalse(server.isRunning)
        XCTAssertTrue(try XCTUnwrap(listeners.first).cancelled)

        start()
        XCTAssertEqual(listeners.count, 1)
        XCTAssertEqual(replies.count, 1)
        try send(.cancelled)
        XCTAssertEqual(listeners.count, 2)
        start()
        XCTAssertFalse(server.isRunning)
        XCTAssertEqual(replies.count, 1)
        try send(.ready)
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(replies.count, 3)
        XCTAssertTrue(replies.allSatisfy { $0 == nil })
    }

    func testRecoveryKeepsFirstShellUntilExplicitStop() throws {
        let normal = "exec bash --rcfile /initrc -i"
        let failsafe = "exec sh"
        start(shell: normal)
        start(shell: failsafe)
        try send(.ready)
        XCTAssertEqual(queue.sync { server.shell }, normal)

        try send(.failed(.posix(.ENETDOWN)))
        start(shell: failsafe)
        XCTAssertEqual(queue.sync { server.shell }, normal)
        try send(.cancelled)
        start(shell: failsafe)
        try send(.ready)
        XCTAssertEqual(queue.sync { server.shell }, normal)

        server.stop()
        start(shell: failsafe)
        try send(.cancelled)
        try send(.ready)
        XCTAssertEqual(queue.sync { server.shell }, failsafe)
    }

    func testFailedReplacementKeepsShellUntilExplicitStop() throws {
        start(shell: "bash")
        try send(.ready)
        try send(.failed(.posix(.ENETDOWN)))
        try send(.cancelled)
        try send(.failed(.posix(.EADDRINUSE)))
        try send(.cancelled)
        XCTAssertFalse(server.isRunning)

        start(shell: "sh")
        try send(.ready)
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(queue.sync { server.shell }, "bash")

        server.stop()
        start(shell: "sh")
        try send(.cancelled)
        try send(.ready)
        XCTAssertEqual(queue.sync { server.shell }, "sh")
    }

    func testFailedInitialBindAllowsDifferentShellOnRetry() throws {
        start(shell: "bash")
        try send(.failed(.posix(.EADDRINUSE)))
        try send(.cancelled)
        start(shell: "sh")
        try send(.ready)
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(queue.sync { server.shell }, "sh")
    }

    func testAutomaticRecoveryStopsOnBindFailureAndRetriesOnForeground() throws {
        start(shell: "bash")
        try send(.ready)
        try send(.failed(.posix(.ENETDOWN)))
        try send(.cancelled)
        XCTAssertEqual(listeners.count, 2, "Existing sessions reconnect without an explicit start")
        start()
        try send(.failed(.posix(.EADDRINUSE)))
        try send(.cancelled)
        XCTAssertEqual(listeners.count, 2)
        XCTAssertFalse(server.isRunning)
        XCTAssertEqual(replies.count, 2)
        XCTAssertEqual(replies.compactMap { $0 as? NWError }, [.posix(.EADDRINUSE)])

        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        start(shell: "sh")
        try send(.ready)
        XCTAssertEqual(listeners.count, 3)
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(queue.sync { server.shell }, "bash")
    }

    func testStopCancelsPendingRecoveryAndImmediateRestartWaitsForCancellation() throws {
        start()
        try send(.ready)
        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        start()
        server.stop()
        try send(.cancelled)
        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        XCTAssertFalse(server.isRunning)
        XCTAssertEqual(replies.compactMap { ($0 as? URLError)?.code }, [.cancelled])
        XCTAssertEqual(listeners.count, 1)

        start()
        try send(.ready)
        server.stop()
        start()
        XCTAssertEqual(listeners.count, 2)
        try send(.cancelled)
        XCTAssertEqual(listeners.count, 3)
        try send(.ready)
        XCTAssertTrue(server.isRunning)
        XCTAssertEqual(replies.count, 4)
        XCTAssertEqual(replies.compactMap { $0 }.count, 1)
    }

    private func start(shell: String = "test") {
        server.start(shell: shell) { [weak self] error in self?.replies.append(error) }
        queue.sync {}
    }

    private func send(_ state: NWListener.State) throws {
        try queue.sync { try XCTUnwrap(listeners.last).stateUpdateHandler?(state) }
    }
}
