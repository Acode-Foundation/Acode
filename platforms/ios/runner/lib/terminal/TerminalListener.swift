import Foundation

/// Runs on the terminal queue. A listener can be replaced without ending its shell sessions.
final class TerminalListener {
    private let queue: DispatchQueue
    private let makeListener: LocalHTTPServer.ListenerFactory
    private var server: LocalHTTPServer?
    private var stopping: LocalHTTPServer?
    private var starters: [(Error?) -> Void] = []
    private var resumeOnForeground = false
    private(set) var isRunning = false
    var isIdle: Bool { !resumeOnForeground && server == nil && starters.isEmpty }
    var onRequest: ((LocalHTTPRequest, LocalHTTPConnection) -> Void)?

    init(queue: DispatchQueue, makeListener: @escaping LocalHTTPServer.ListenerFactory) {
        self.queue = queue
        self.makeListener = makeListener
    }

    func start(_ completion: @escaping (Error?) -> Void) {
        if isRunning { completion(nil); return }
        starters.append(completion)
        listenIfNeeded()
    }

    func stop() {
        resumeOnForeground = false
        finishStarts(URLError(.cancelled))
        retire()
    }

    func relisten() {
        guard resumeOnForeground else { return }
        if isRunning { retire() }
        // Existing tabs reconnect by PID without requesting another start.
        if starters.isEmpty { start { _ in } }
    }

    private func listenIfNeeded() {
        guard server == nil, stopping == nil, !starters.isEmpty else { return }
        do {
            let server = try LocalHTTPServer(port: TerminalServer.port, queue: queue, makeListener: makeListener)
            self.server = server
            server.onRequest = onRequest
            server.onFailure = { [weak self, weak server] in
                guard let self, let server, self.server === server else { return }
                self.relisten()
            }
            server.start { [weak self, weak server] result in
                guard let self, let server, self.server === server else { return }
                switch result {
                case .success:
                    self.isRunning = true
                    self.resumeOnForeground = true
                    self.finishStarts(nil)
                case .failure(let error):
                    self.finishStarts(error)
                    self.retire()
                }
            }
        } catch { finishStarts(error) }
    }

    private func retire() {
        guard let server else { return }
        isRunning = false
        self.server = nil
        stopping = server
        server.stop { [weak self] in
            self?.stopping = nil
            self?.listenIfNeeded()
        }
    }

    private func finishStarts(_ error: Error?) {
        let callbacks = starters
        starters.removeAll()
        for callback in callbacks { callback(error) }
    }
}
