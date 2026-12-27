import AcodeAlpine
import UIKit
import WebKit

/// Keeps running commands and held work alive while another app is in front, then suspends the guest.
/// Idle shells never hold the app awake. Used on the main queue.
final class BackgroundSession {
    struct Guest {
        let busy: () -> Bool
        let setUnattended: (Bool) -> Void
        let suspend: () -> Void
        let resume: () -> Void
    }

    /// Posted after a real suspension, when iOS may have reclaimed listening sockets.
    static let didResume = Notification.Name("app.acode.terminal.didResume")
    @MainActor static let shared = BackgroundSession(guest: .alpine, grace: UIApplication.shared, runtime: makeRuntime())
    static let limit: TimeInterval = 60 * 60
    /// Chained commands leave the shell idle for a moment between jobs.
    private static let idleLimit: TimeInterval = 3
    /// Quick commands should not start a Live Activity.
    private static let settleTime: TimeInterval = 2

    private let guest: Guest
    private let grace: GracePeriod
    private let runtime: ExtendedRuntime?
    private let now: () -> Date
    private var notifications = NotificationCenter.default
    private var graceTask = UIBackgroundTaskIdentifier.invalid
    private var title = "Acode"
    private var summary = ""
    private var leftAt: Date?
    private var busyAt = Date.distantPast
    private var busySince: Date?
    private var requestedAt: Date?
    private var stoppedByUser = false
    private var timer: Timer?
    private var extended = false
    private var background = false
    private var suspended = false
    private(set) var held: PageAwake?
    var enabled = true
    var onSuspend: (() -> Void)?
    private var busy: Bool { held != nil || (enabled && guest.busy()) }

    init(guest: Guest, grace: GracePeriod, runtime: ExtendedRuntime?, now: @escaping () -> Date = Date.init) {
        self.guest = guest
        self.grace = grace
        self.runtime = runtime
        self.now = now
        runtime?.onStart = { [weak self] in self?.extended = true }
        runtime?.onExpire = { [weak self] in self?.runtimeExpired() }
    }

    func observe(_ notifications: NotificationCenter) {
        self.notifications = notifications
        let handlers: [(Notification.Name, (BackgroundSession) -> Void)] = [
            (UIApplication.willResignActiveNotification, { $0.leave() }),
            (UIApplication.didEnterBackgroundNotification, { $0.enterBackground() }),
            (UIApplication.willEnterForegroundNotification, { $0.enterForeground() }),
            (UIApplication.didBecomeActiveNotification, { $0.becomeActive() }),
        ]
        for (name, handler) in handlers {
            notifications.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                if let self { handler(self) }
            }
        }
    }

    func describe(title: String, summary: String) {
        self.title = title.isEmpty ? "Acode" : title
        self.summary = summary
        if requestedAt != nil, !background { runtime?.rename(title: self.title, summary: summary) }
    }

    /// Keeps `page` itself running in the background too, whatever the commands do.
    func hold(_ page: WKWebView?) {
        held?.stop()
        held = page.map(PageAwake.init)
        if background, leftAt != nil { held?.start() }
    }

    /// Checks on the work, reports progress and ends the session when there is nothing left to run.
    func tick() {
        let time = now()
        if busy {
            busyAt = time
            busySince = busySince ?? time
        }
        let idle = time.timeIntervalSince(busyAt) >= Self.idleLimit
        if idle {
            busySince = nil
            stoppedByUser = false
        }
        if let requestedAt { runtime?.report(elapsed: Int64(time.timeIntervalSince(requestedAt))) }
        if let leftAt {
            if idle { finish(success: true) }
            else if time.timeIntervalSince(leftAt) >= Self.limit { finish(success: false) }
        } else if idle {
            endRuntime(success: true)
        } else if let busySince, requestedAt == nil, !stoppedByUser, time.timeIntervalSince(busySince) >= Self.settleTime {
            // Requested while Acode is open, so one task lasts across app switches instead of a new one each time.
            requestRuntime()
        }
    }

    // The last chance to request extended runtime: iOS refuses it once the app is in the background.
    private func leave() {
        let time = now()
        let running = busy
        guard leftAt == nil, running || time.timeIntervalSince(busyAt) < Self.idleLimit else { return }
        leftAt = time
        busyAt = time
        stoppedByUser = false
        // A script between two commands already has a request; a quick command that just ended needs none.
        if !extended, running || requestedAt != nil { requestRuntime() }
        startTimer()
    }

    private func becomeActive() {
        leftAt = nil
        endGrace()
        startTimer()
    }

    private func requestRuntime() {
        requestedAt = requestedAt ?? now()
        runtime?.request(title: title, summary: summary)
    }

    private func endRuntime(success: Bool) {
        guard requestedAt != nil else { return }
        requestedAt = nil
        extended = false
        runtime?.end(success: success)
    }

    private func startTimer() {
        timer?.invalidate()
        let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func enterBackground() {
        background = true
        guest.setUnattended(true)
        // Work can also start while the app is inactive but still visible.
        leave()
        guard leftAt != nil else {
            stopTimer()
            suspend()
            endRuntime(success: true)
            return
        }
        held?.start()
        graceTask = grace.begin { [weak self] in self?.graceExpired() }
        if graceTask == .invalid, !extended { finish(success: false) }
    }

    private func enterForeground() {
        background = false
        leftAt = nil
        endGrace()
        guest.setUnattended(false)
        held?.stop()
        guard suspended else { return }
        suspended = false
        guest.resume()
        notifications.post(name: Self.didResume, object: nil)
    }

    private func finish(success: Bool) {
        if leftAt != nil {
            leftAt = nil
            stopTimer()
            if background { suspend() }
            endRuntime(success: success)
        }
        endGrace()
    }

    private func stopTimer() {
        timer?.invalidate()
        timer = nil
    }

    private func suspend() {
        guard !suspended else { return }
        suspended = true
        onSuspend?()
        held?.stop()
        guest.suspend()
    }

    private func runtimeExpired() {
        extended = false
        guard !background else { finish(success: false); return }
        stoppedByUser = true
        endRuntime(success: false)
    }

    private func graceExpired() {
        if extended { endGrace() } else { finish(success: false) }
    }

    private func endGrace() {
        guard graceTask != .invalid else { return }
        grace.end(graceTask)
        graceTask = .invalid
    }

    private static func makeRuntime() -> ExtendedRuntime? {
        if #available(iOS 26.0, *) { return ContinuedTask() }
        return nil
    }
}

protocol GracePeriod {
    func begin(onExpire: @escaping () -> Void) -> UIBackgroundTaskIdentifier
    func end(_ task: UIBackgroundTaskIdentifier)
}

extension UIApplication: GracePeriod {
    func begin(onExpire: @escaping () -> Void) -> UIBackgroundTaskIdentifier {
        beginBackgroundTask(withName: "Terminal", expirationHandler: onExpire)
    }

    func end(_ task: UIBackgroundTaskIdentifier) { endBackgroundTask(task) }
}

private extension BackgroundSession.Guest {
    static let alpine = Self(
        busy: { AlpineRuntime.shared.busy || TerminalServer.shared.busy || alpine_terminal_serving() },
        setUnattended: { TerminalServer.shared.setUnattended($0) },
        // Guest servers keep listening across suspension; iOS reclaims their host sockets meanwhile.
        suspend: {
            TerminalServer.shared.releasePages()
            alpine_suspend()
        },
        resume: { alpine_resume() }
    )
}
