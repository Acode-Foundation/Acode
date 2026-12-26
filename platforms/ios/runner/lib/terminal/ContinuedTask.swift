import BackgroundTasks

/// Runtime granted beyond the short grace period every app gets. Used on the main queue.
protocol ExtendedRuntime: AnyObject {
    var onStart: (() -> Void)? { get set }
    var onExpire: (() -> Void)? { get set }
    func request(title: String, summary: String)
    func rename(title: String, summary: String)
    func report(elapsed: Int64)
    func end(success: Bool)
}

/// The system shows this task as a Live Activity with a Stop button, and may end it early.
@available(iOS 26.0, *)
final class ContinuedTask: ExtendedRuntime {
    /// Seconds. Every change redraws the Live Activity, but iOS ends a task that seems stalled.
    private static let reportInterval: Int64 = 5
    private static let totalUnits: Int64 = 1_000_000
    /// Seconds until the progress ring is half full.
    private static let halfway: Int64 = 1800
    private let identifier = "\(Bundle.main.bundleIdentifier ?? "").terminal.session"
    private var task: BGContinuedProcessingTask?
    private var requested = false
    var onStart: (() -> Void)?
    var onExpire: (() -> Void)?

    init?() {
        let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { [weak self] task in
            guard let self, let task = task as? BGContinuedProcessingTask else { task.setTaskCompleted(success: false); return }
            started(task)
        }
        guard registered else { return nil }
    }

    func request(title: String, summary: String) {
        guard !requested else { return }
        requested = true
        let request = BGContinuedProcessingTaskRequest(identifier: identifier, title: title, subtitle: summary)
        // A queued request could start long after the command it was meant for.
        request.strategy = .fail
        do { try BGTaskScheduler.shared.submit(request) } catch {
            requested = false
            print("Background runtime was not granted: \(error)")
        }
    }

    func rename(title: String, summary: String) { task?.updateTitle(title, subtitle: summary) }

    /// iOS requires progress, but a server has no end, so it only ever approaches the total.
    func report(elapsed: Int64) {
        guard let progress = task?.progress else { return }
        let seconds = elapsed / Self.reportInterval * Self.reportInterval
        let completed = Self.totalUnits * seconds / (seconds + Self.halfway)
        if progress.totalUnitCount != Self.totalUnits { progress.totalUnitCount = Self.totalUnits }
        if progress.completedUnitCount != completed { progress.completedUnitCount = completed }
    }

    func end(success: Bool) {
        if requested, task == nil { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier) }
        requested = false
        task?.expirationHandler = nil
        task?.setTaskCompleted(success: success)
        task = nil
    }

    private func started(_ task: BGContinuedProcessingTask) {
        guard requested else { task.setTaskCompleted(success: true); return }
        self.task = task
        task.expirationHandler = { [weak self] in
            DispatchQueue.main.async { self?.onExpire?() }
        }
        onStart?()
    }
}
