import WebKit

/// WebKit lets the process of a hidden page be suspended, but not during a pending script call.
/// It cancels that protection about 30 seconds into the background, so the call is renewed.
/// Used on the main queue.
final class PageAwake {
    private weak var page: WKWebView?
    private var timer: Timer?
    var active: Bool { timer != nil }

    init(_ page: WKWebView?) { self.page = page }

    func start() {
        timer?.invalidate()
        renew()
        timer = .scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.renew() }
    }

    func stop() {
        guard active else { return }
        timer?.invalidate()
        timer = nil
        run("globalThis.release?.()")
    }

    private func renew() {
        run("globalThis.release?.(); await new Promise(resolve => { globalThis.release = resolve; })")
    }

    private func run(_ script: String) {
        page?.callAsyncJavaScript(script, in: nil, in: .defaultClient)
    }
}
