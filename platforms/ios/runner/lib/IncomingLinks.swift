import Foundation

@MainActor
final class IncomingLinks {
    static let shared = IncomingLinks()
    private struct Delivery {
        let id = UUID().uuidString
        let intent: [String: Any]
        var isSent = false

        var payload: [String: Any] { intent.merging(["deliveryId": id]) { $1 } }
    }

    /// Kept until the page confirms them: iOS can end the web process while Acode is
    /// in the background, and a link sent to that dead page would be lost.
    private var unconfirmed: [Delivery] = []
    private var listener: Callback?
    private var pendingAuth: URL?
    var authenticationHandler: ((URL) -> Void)? {
        didSet {
            if let pendingAuth, let authenticationHandler {
                self.pendingAuth = nil
                authenticationHandler(pendingAuth)
            }
        }
    }

    func receive(_ url: URL) {
        if url.scheme == "acode", url.host == "auth", url.path == "/callback" {
            if let authenticationHandler { authenticationHandler(url) }
            else { pendingAuth = url }
            return
        }
        var intent: [String: Any] = ["action": "android.intent.action.VIEW", "data": url.absoluteString]
        if url.isFileURL {
            let files = AppFiles.shared
            do {
                if (try? files.resolve(url.absoluteString)) == nil {
                    try files.remember(url)
                }
                intent["data"] = "file://" + url.path
                intent["fileUri"] = intent["data"]
                intent["uris"] = [intent["data"]!]
            } catch { intent["error"] = error.localizedDescription }
        }
        unconfirmed.append(Delivery(intent: intent))
        notifyListener()
        NotificationCenter.default.post(name: .acodeDeepLink, object: url)
    }

    func listen(_ callback: Callback) { listener?.release(); listener = callback }

    func current(_ callback: Callback) {
        callback.success(nextPayload() ?? [:])
        notifyListener()
    }

    func confirm(_ id: String) { unconfirmed.removeAll { $0.id == id } }

    func reset() {
        listener?.release()
        listener = nil
        for index in unconfirmed.indices { unconfirmed[index].isSent = false }
    }

    private func notifyListener() {
        guard let listener else { return }
        while let payload = nextPayload() { listener.success(payload, keep: true) }
    }

    private func nextPayload() -> [String: Any]? {
        guard let index = unconfirmed.firstIndex(where: { !$0.isSent }) else { return nil }
        unconfirmed[index].isSent = true
        return unconfirmed[index].payload
    }
}
