import Foundation
import WebKit

/// One private WebKit client per interactive shell. Guest commands,
/// web workers and the controlling page each get a different capability.
final class WebTerminalRuntime {
    private let assets = AlpineRuntime.shared.assets.appendingPathComponent("WebTerminal")
    private let queue: DispatchQueue
    private let server: LocalHTTPServer
    private let network: WebTerminalNetwork
    private let http: WebTerminalHTTP
    private let worker = UUID().uuidString
    private let control = UUID().uuidString
    private let guest = UUID().uuidString
    private var host = ""
    private var socket: LocalWebSocket?
    private var view: WKWebView?
    private(set) var awake: PageAwake?
    private var jobs = [String: WebTerminalJob]()
    private var ready: ((String?) -> Void)?
    private var terminal = [String: Int]()
    private var stopped = false
    private var draining = false
    var onFailure: (() -> Void)?

    init(queue: DispatchQueue) throws {
        guard FileManager.default.fileExists(atPath: assets.appendingPathComponent("index.html").path) else {
            throw LocalHTTPError(503)
        }
        self.queue = queue
        network = WebTerminalNetwork(queue: queue)
        http = WebTerminalHTTP(queue: queue)
        server = try LocalHTTPServer(port: 0, queue: queue)
    }

    func start(_ completion: @escaping (String?) -> Void) {
        ready = completion
        network.onBindError = { [weak self] port in
            for job in self?.jobs.values ?? [:].values {
                job.write("Terminal: unable to bind localhost:\(port)\n", stream: 2)
            }
        }
        server.onRequest = { [weak self] request, client in self?.route(request, client) }
        server.start { [weak self] result in
            guard let self, !stopped else { return }
            guard case let .success(port) = result else { stop(); return }
            host = "127.0.0.1:\(port)"
            network.controlPort = UInt16(port)
            http.controlPort = UInt16(port)
            let address = URL(string: "http://\(host)/\(worker)/index.html#\(control)")!
            DispatchQueue.main.async { [self] in
                let config = WKWebViewConfiguration()
                config.websiteDataStore = .nonPersistent()
                config.preferences.inactiveSchedulingPolicy = .none
                self.view = WKWebView(frame: .zero, configuration: config)
                self.awake = PageAwake(self.view)
                self.view?.load(URLRequest(url: address))
            }
        }
        queue.asyncAfter(deadline: .now() + 15) { [weak self] in
            if self?.ready != nil { self?.stop() }
        }
    }

    /// Allow the guest's final project changes to reach disk before tearing down WebKit.
    func finish() {
        guard !stopped, !draining else { return }
        guard !jobs.isEmpty, socket != nil else { stop(); return }
        draining = true
        for job in Array(jobs.values) { job.close() }
        queue.asyncAfter(deadline: .now() + 2) { [self] in stop() }
    }

    func stop() {
        guard !stopped else { return }
        stopped = true
        let callback = ready
        ready = nil
        for job in Array(jobs.values) { job.close(125) }
        network.stop()
        http.stop()
        socket?.onClose = nil
        socket?.close()
        socket = nil
        server.stop()
        DispatchQueue.main.async { [self] in awake?.stop(); view?.stopLoading(); view = nil }
        callback?(nil)
    }

    func setUnattended(_ unattended: Bool) {
        DispatchQueue.main.async { [self] in unattended ? awake?.start() : awake?.stop() }
    }

    func resize(rows: Int, cols: Int) {
        terminal = ["rows": rows, "cols": cols]
        send(["type": "resize", "terminal": terminal])
    }

    private func route(_ request: LocalHTTPRequest, _ client: LocalHTTPConnection) {
        let path = request.target
        let origin = request.headers["origin"]
        if path == "/\(guest)/exec", request.method == "POST", origin == nil {
            guard !draining, socket != nil, jobs.count < 32, let job = WebTerminalJob(request, client: client) else {
                client.respond(status: 400); return
            }
            jobs[job.id] = job
            job.notify = { [weak self, weak job] message in
                self?.send(message)
                if message["type"] as? String == "cancel" {
                    self?.queue.asyncAfter(deadline: .now() + 10) { [weak job] in job?.close(130) }
                }
            }
            job.onFinish = { [weak self, id = job.id] in
                guard let self else { return }
                jobs.removeValue(forKey: id)
                if draining && jobs.isEmpty { stop() }
            }
            job.start()
            return
        }
        guard request.headers["host"] == host, origin == nil || origin == "http://" + host else {
            client.respond(status: 403); return
        }
        if path == "/\(worker)/dns" { http.lookup(request, client); return }
        if path == "/\(worker)/fetch" { http.fetch(request, client); return }
        if path.hasPrefix("/\(control)/project/") {
            let parts = path.split(separator: "/")
            guard parts.count == 4, let job = jobs[String(parts[2])] else { client.respond(status: 404); return }
            job.project.handle(String(parts[3]), request, client, queue: queue)
            return
        }
        if path == "/\(worker)/net" || path == "/\(control)/commands" {
            guard origin != nil, let ws = LocalWebSocket.accept(request, client: client) else {
                client.respond(status: 403); return
            }
            if path.hasSuffix("/net") { network.attach(ws); return }
            guard socket == nil else { ws.close(); return }
            socket = ws
            ws.onMessage = { [weak self] bytes, _ in self?.receive(bytes) }
            ws.onClose = { [weak self] in self?.onFailure?(); self?.stop() }
            return
        }
        guard request.method == "GET", !path.contains(".."),
              path.hasPrefix("/\(worker)/") || path == "/vendor/npm-pack.bin" else {
            client.respond(status: 404); return
        }
        let name = path.hasPrefix("/vendor/") ? String(path.dropFirst()) : String(path.dropFirst(worker.count + 2))
        let file = assets.appendingPathComponent(name)
        guard let mime = ["html": "text/html", "js": "text/javascript", "bin": "application/octet-stream"][file.pathExtension],
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else { client.respond(status: 404); return }
        client.respond(status: 200, headers: [
            "Cache-Control": "private, max-age=3600, immutable",
            "Content-Type": mime, "Referrer-Policy": "no-referrer", "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin",
            "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-eval' blob:; worker-src 'self' blob:; connect-src 'self' data: ws://\(host); frame-ancestors 'none'"
        ], body: data)
    }

    private func send(_ message: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        socket?.send(data, text: true)
    }

    private func receive(_ data: Data) {
        guard let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let type = msg["type"] as? String else { return }
        if type == "ready", let callback = ready {
            ready = nil
            let port = host.split(separator: ":").last!
            let folders = WebTerminalProject.sharedFolders.flatMap { name, url in
                [url.path, url.resolvingSymlinksInPath().path].map { name == "persistent" ? $0 + "/" : $0 }
            }.filter { !$0.contains("\n") }.joined(separator: "\n")
            callback("export ACODE_WEB_PORT=\(port) ACODE_WEB_KEY=\(guest) ACODE_WEB_FOLDERS=\(shellQuote(folders)); ")
            return
        }
        if type == "failed" { stop(); return }
        guard let id = msg["id"] as? String, let job = jobs[id] else { return }
        if type == "consumed" { job.inputConsumed(); return }
        if type == "exit", let status = msg["status"] as? Int {
            job.close(status)
        } else if type == "output", let text = msg["text"] as? String, let stream = msg["stream"] as? Int, (1...2).contains(stream) {
            job.write(text, stream: UInt8(stream)) { [weak self] in self?.send(["type": "ack", "id": id, "stream": stream]) }
        }
    }
}
