import UIKit
import WebKit
import XCTest
@testable import runner

final class BackgroundSessionTests: XCTestCase {
    private let notifications = NotificationCenter()
    private let grace = FakeGrace()
    private let runtime = FakeRuntime()
    private var busy = true
    private var events: [String] = []
    private var time = Date(timeIntervalSince1970: 0)

    func testIdleShellSuspendsImmediatelyWithoutAskingForRuntime() {
        busy = false
        let session = makeSession()
        leaveApp()
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events, [])
        XCTAssertNil(grace.onExpire)
        withExtendedLifetime(session) {}
    }

    func testAGapBetweenCommandsWhenLeavingDoesNotPauseTheScript() {
        let session = makeSession()
        advance(session, 0)
        advance(session, 2)
        runtime.onStart?()
        busy = false
        leaveApp()
        XCTAssertEqual(events, ["unattended"])
        busy = true
        advance(session, 60)
        XCTAssertEqual(events, ["unattended"])
    }

    func testACommandThatJustEndedStartsNoLiveActivity() {
        let session = makeSession()
        advance(session, 0)
        busy = false
        leaveApp()
        advance(session, 3)
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events, [])
    }

    func testWorkStartedWhileInactiveGetsTheGracePeriod() {
        busy = false
        let session = makeSession()
        notifications.post(name: UIApplication.willResignActiveNotification, object: nil)
        busy = true
        notifications.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
        XCTAssertEqual(events, ["unattended"])
        XCTAssertNotNil(grace.onExpire)
        withExtendedLifetime(session) {}
    }

    func testRunningCommandOutlivesTheGracePeriodAndReportsProgress() {
        let session = makeSession()
        session.describe(title: "Terminals running: 1", summary: "npm run dev")
        leaveApp()
        XCTAssertEqual(runtime.events, ["request Terminals running: 1 npm run dev"])
        runtime.onStart?()
        grace.onExpire?()
        advance(session, 120)
        XCTAssertEqual(events, ["unattended"])
        XCTAssertEqual(runtime.events.last, "report 120")
        XCTAssertTrue(grace.ended)

        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        XCTAssertEqual(events, ["unattended", "attended"], "Nothing was suspended, so no socket needs to be recreated")
        advance(session, 1)
        XCTAssertEqual(runtime.events.last, "report 121", "The runtime stays for the next time the user leaves")
        busy = false
        advance(session, 3)
        XCTAssertEqual(runtime.events.last, "end true")
    }

    func testFinishedCommandEndsTheSessionAfterAShortIdlePeriod() {
        let session = makeSession()
        leaveApp()
        runtime.onStart?()
        busy = false
        advance(session, 1)
        busy = true
        advance(session, 1)
        busy = false
        advance(session, 2)
        XCTAssertEqual(events, ["unattended"], "A pause between chained commands must not end the session")
        advance(session, 1)
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events.last, "end true")
    }

    func testCommandIsPausedWhenNoRuntimeWasGranted() {
        let session = makeSession(runtime: nil)
        leaveApp()
        advance(session, 20)
        XCTAssertEqual(events, ["unattended"])
        grace.onExpire?()
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertTrue(grace.ended)

        let resumed = expectation(forNotification: BackgroundSession.didResume, object: nil, notificationCenter: notifications)
        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)
        wait(for: [resumed], timeout: 1)
        XCTAssertEqual(events, ["unattended", "suspend", "attended", "resume"])
    }

    func testStopButtonAndTimeLimitPauseTheCommand() {
        let stopped = makeSession()
        leaveApp()
        runtime.onStart?()
        runtime.onExpire?()
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events.last, "end false")
        notifications.post(name: UIApplication.willEnterForegroundNotification, object: nil)

        events = []
        leaveApp()
        runtime.onStart?()
        advance(stopped, BackgroundSession.limit)
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events.last, "end false")
    }

    func testBriefInterruptionNeverSuspends() {
        let session = makeSession()
        notifications.post(name: UIApplication.willResignActiveNotification, object: nil)
        notifications.post(name: UIApplication.didBecomeActiveNotification, object: nil)
        XCTAssertEqual(events, [])
        busy = false
        advance(session, 3)
        XCTAssertEqual(runtime.events.last, "end true")
    }

    func testRuntimeIsRequestedOnceWhileTheAppIsOpen() {
        let session = makeSession()
        advance(session, 0)
        advance(session, 1)
        XCTAssertEqual(runtime.events, [], "A quick command must not start a Live Activity")
        advance(session, 1)
        XCTAssertEqual(runtime.events, ["request Acode "])
        runtime.onStart?()
        session.describe(title: "Terminals running: 2", summary: "")
        leaveApp()
        XCTAssertEqual(runtime.events, ["request Acode ", "rename Terminals running: 2 "])
        XCTAssertEqual(events, ["unattended"])
    }

    func testStopWhileTheAppIsOpenLastsUntilTheUserLeaves() {
        let session = makeSession()
        advance(session, 0)
        advance(session, 2)
        runtime.onStart?()
        runtime.onExpire?()
        advance(session, 5)
        XCTAssertEqual(runtime.events, ["request Acode ", "end false"])
        leaveApp()
        XCTAssertEqual(runtime.events.last, "request Acode ")
    }

    @MainActor
    func testHoldKeepsRunningWithoutACommandUntilItIsReleased() {
        busy = false
        let session = makeSession()
        session.enabled = false
        session.onSuspend = { [unowned self] in events.append("reported") }
        let page = WKWebView()
        session.hold(page)
        leaveApp()
        runtime.onStart?()
        advance(session, 60)
        XCTAssertEqual(events, ["unattended"])
        session.hold(nil)
        advance(session, 3)
        XCTAssertEqual(events, ["unattended", "reported", "suspend"])
    }

    @MainActor
    func testStopAlsoReleasesAHeldPage() {
        busy = false
        let session = makeSession()
        let page = WKWebView()
        session.hold(page)
        leaveApp()
        runtime.onStart?()
        XCTAssertEqual(session.held?.active, true)
        runtime.onExpire?()
        XCTAssertEqual(session.held?.active, false)
    }

    func testDisabledSettingSuspendsARunningCommand() {
        let session = makeSession()
        session.enabled = false
        leaveApp()
        XCTAssertEqual(events, ["unattended", "suspend"])
        XCTAssertEqual(runtime.events, [])
    }

    private func makeSession() -> BackgroundSession { makeSession(runtime: runtime) }

    private func makeSession(runtime: ExtendedRuntime?) -> BackgroundSession {
        let guest = BackgroundSession.Guest(
            busy: { [unowned self] in busy },
            setUnattended: { [unowned self] in events.append($0 ? "unattended" : "attended") },
            suspend: { [unowned self] in events.append("suspend") },
            resume: { [unowned self] in events.append("resume") }
        )
        let session = BackgroundSession(guest: guest, grace: grace, runtime: runtime, now: { [unowned self] in time })
        session.observe(notifications)
        return session
    }

    private func leaveApp() {
        notifications.post(name: UIApplication.willResignActiveNotification, object: nil)
        notifications.post(name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    private func advance(_ session: BackgroundSession, _ seconds: TimeInterval) {
        time += seconds
        session.tick()
    }
}

private final class FakeGrace: GracePeriod {
    private(set) var onExpire: (() -> Void)?
    private(set) var ended = false

    func begin(onExpire: @escaping () -> Void) -> UIBackgroundTaskIdentifier {
        self.onExpire = onExpire
        ended = false
        return UIBackgroundTaskIdentifier(rawValue: 7)
    }

    func end(_ task: UIBackgroundTaskIdentifier) { ended = true }
}

private final class FakeRuntime: ExtendedRuntime {
    private(set) var events: [String] = []
    var onStart: (() -> Void)?
    var onExpire: (() -> Void)?

    func request(title: String, summary: String) { events.append("request \(title) \(summary)") }
    func rename(title: String, summary: String) { events.append("rename \(title) \(summary)") }
    func report(elapsed: Int64) { events.append("report \(elapsed)") }
    func end(success: Bool) { events.append("end \(success)") }
}
