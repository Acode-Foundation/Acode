import Foundation
import WebKit

final class EmbeddedProxyServer {
    private final class Listener {
        enum State { case starting, ready, stopping }
        let server: LocalHTTPServer
        var state = State.starting
        weak var restartWebView: WKWebView?

        init(_ server: LocalHTTPServer) { self.server = server }
    }

    static let shared = EmbeddedProxyServer()
    private let queue: DispatchQueue
    private let makeListener: LocalHTTPServer.ListenerFactory
    private var listeners: [Int: Listener] = [:]
    private var pending: [String: LocalHTTPConnection] = [:]

    init(queue: DispatchQueue = DispatchQueue(label: "acode.embeddedProxy", qos: .userInitiated),
         makeListener: @escaping LocalHTTPServer.ListenerFactory = LocalHTTPServer.makeListener) {
        self.queue = queue
        self.makeListener = makeListener
    }

    /// Returns whether the start was accepted. Use hasServer to check readiness.
    func startServer(port: Int, webView: WKWebView) -> Bool {
        queue.sync { start(port, webView: webView) }
    }

    func stopServer(port: Int) {
        queue.sync { stop(port) }
    }

    func stopAll() {
        queue.sync {
            for port in Array(listeners.keys) { stop(port) }
        }
    }

    func hasServer(port: Int) -> Bool {
        queue.sync { listeners[port]?.state == .ready }
    }

    func cancelAllPending() {
        queue.sync {
            let clients = Array(pending.values)
            pending.removeAll()
            for client in clients { client.cancel() }
        }
    }

    func sendResponseStart(requestId: String, status: Int, statusText: String, headersJson: String) {
        queue.async { [weak self] in
            guard let client = self?.pending[requestId], (200...599).contains(status) else { return }
            let headers = (try? JSONSerialization.jsonObject(with: Data(headersJson.utf8))) as? [String: String] ?? [:]
            let length = headers.first { $0.key.lowercased() == "content-length" }.flatMap { UInt64($0.value) }
            client.startResponse(status: status, headers: headers, length: length)
        }
    }

    func sendResponseData(requestId: String, chunkBase64: String, index: Int) {
        queue.async { [weak self] in
            guard let client = self?.pending[requestId], let data = Data(base64Encoded: chunkBase64) else { return }
            client.send(data)
        }
    }

    func sendResponseEnd(requestId: String) {
        queue.async { [weak self] in self?.pending[requestId]?.end() }
    }

    func sendResponseError(requestId: String, errorMessage: String) {
        queue.async { [weak self] in
            self?.pending[requestId]?.respond(status: 502, headers: ["Content-Type": "text/plain"], body: Data(errorMessage.utf8))
        }
    }

    private func start(_ port: Int, webView: WKWebView) -> Bool {
        if let listener = listeners[port] {
            if listener.state == .stopping { listener.restartWebView = webView }
            return true
        }
        guard (1...65535).contains(port),
              let server = try? LocalHTTPServer(port: port, queue: queue, makeListener: makeListener) else { return false }
        let listener = Listener(server)
        listeners[port] = listener
        server.onRequest = { [weak self, weak webView] request, client in
            guard let self else { client.cancel(); return }
            self.pending[client.id] = client
            let cleanup = client.onClose
            client.onClose = { [weak self, weak client] in
                cleanup?()
                if let client { self?.pending.removeValue(forKey: client.id) }
            }
            let headers = String(data: (try? JSONSerialization.data(withJSONObject: request.headers)) ?? Data(), encoding: .utf8) ?? "{}"
            DispatchQueue.main.async {
                guard let webView else { self.sendResponseError(requestId: client.id, errorMessage: "WebView closed"); return }
                webView.callAsyncJavaScript("window.__acodeProxy.httpRequest(id,method,url,headers,body)",
                    arguments: ["id": client.id, "method": request.method, "url": request.target,
                                "headers": headers, "body": String(decoding: request.body, as: UTF8.self)],
                    in: nil, in: .page) { result in
                    if case .failure = result { self.sendResponseError(requestId: client.id, errorMessage: "Preview request handler unavailable") }
                }
            }
        }
        server.onFailure = { [weak self, weak listener] in
            guard let self, let listener, self.listeners[port] === listener else { return }
            self.stop(port)
        }
        server.start { [weak self, weak listener] result in
            guard let self, let listener, self.listeners[port] === listener, listener.state == .starting else { return }
            switch result {
            case .success: listener.state = .ready
            case .failure: self.stop(port)
            }
        }
        return true
    }

    private func stop(_ port: Int) {
        guard let listener = listeners[port] else { return }
        listener.restartWebView = nil
        guard listener.state != .stopping else { return }
        listener.state = .stopping
        listener.server.stop { [weak self, weak listener] in
            guard let self, let listener, self.listeners[port] === listener else { return }
            self.listeners.removeValue(forKey: port)
            if let webView = listener.restartWebView { _ = self.start(port, webView: webView) }
        }
    }
}
