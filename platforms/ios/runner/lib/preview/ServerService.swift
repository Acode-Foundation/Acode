import Foundation

final class ServerService: BaseService {
    private final class Server {
        let transport: LocalHTTPServer
        var handler: Callback?
        var replacementHandler: Callback?
        var pending: [String: (LocalHTTPRequest, LocalHTTPConnection)] = [:]
        var starters: [Callback] = []
        var ready = false
        /// Starts again once it has stopped, with the same request handler.
        var restarts = false
        init(_ transport: LocalHTTPServer) { self.transport = transport }
    }

    private let queue: DispatchQueue
    private let makeListener: LocalHTTPServer.ListenerFactory
    private var servers: [Int: Server] = [:]
    private var stopping: [Int: Server] = [:]

    required convenience init(bridge: Bridge) {
        self.init(bridge: bridge, queue: DispatchQueue(label: "app.acode.preview"), makeListener: LocalHTTPServer.makeListener)
    }

    init(bridge: Bridge, queue: DispatchQueue, notifications: NotificationCenter = .default, makeListener: @escaping LocalHTTPServer.ListenerFactory) {
        self.queue = queue
        self.makeListener = makeListener
        super.init(bridge: bridge)
        // iOS reclaims listening sockets of suspended apps, while the page that uses them stays open.
        notifications.addObserver(forName: BackgroundSession.didResume, object: nil, queue: nil) { [weak self] _ in
            self?.queue.async { [weak self] in
                guard let self else { return }
                for (port, server) in self.servers where server.ready { self.restart(port) }
            }
        }
    }

    override func reset() {
        queue.async {
            for server in self.stopping.values {
                server.restarts = false
                server.replacementHandler?.release(); server.replacementHandler = nil
                for callback in server.starters { callback.error("Server stopped") }
                server.starters.removeAll()
            }
            for port in Array(self.servers.keys) { self.stop(port) }
        }
    }

    override func exec(action: String, args: [Any], callback: Callback) {
        queue.async { [self] in
            guard let port = args[safe: 0] as? Int, (1...65535).contains(port) else { callback.error("Invalid server port"); return }
            do {
                switch action {
                case "start": try self.start(port, callback: callback)
                case "stop": stop(port, callback: callback)
                case "setOnRequestHandler":
                    if let server = self.servers[port] {
                        server.handler?.release(); server.handler = callback
                    } else if let server = self.stopping[port], server.restarts || !server.starters.isEmpty {
                        server.replacementHandler?.release(); server.replacementHandler = callback
                    } else { callback.error("Server not started on port \(port)") }
                case "send":
                    guard let server = self.servers[port] else { callback.error("Server not running"); return }
                    guard let id = args[safe: 1] as? String, let (request, client) = server.pending.removeValue(forKey: id),
                          let response = args[safe: 2] as? [String: Any] else { callback.error("Invalid preview response"); return }
                    do { try PreviewResponse.send(response, request: request, client: client); callback.success() }
                    catch {
                        client.respond(status: FileFailure.code(error) == 1 ? 404 : 403)
                        callback.error(error.localizedDescription)
                    }
                default: callback.error("Unknown Server action: \(action)")
                }
            } catch { callback.error(error.localizedDescription) }
        }
    }

    private func restart(_ port: Int) {
        guard let server = servers[port] else { return }
        server.restarts = true
        server.replacementHandler = server.handler
        server.handler = nil
        stop(port)
    }

    private func stop(_ port: Int, callback: Callback? = nil) {
        if let server = stopping[port], server.restarts {
            server.restarts = false
            server.replacementHandler?.release(); server.replacementHandler = nil
            server.transport.stop { callback?.success() }
            return
        }
        guard let server = servers.removeValue(forKey: port) else { callback?.error("Server not started on port \(port)"); return }
        server.handler?.release()
        stopping[port] = server
        server.transport.stop { [weak self] in
            guard let self, let server = self.stopping.removeValue(forKey: port) else { return }
            callback?.success()
            let starters = server.starters; server.starters.removeAll()
            if server.restarts { try? self.start(port) }
            for starter in starters {
                do { try self.start(port, callback: starter) }
                catch { starter.error(error.localizedDescription) }
            }
            if let replacement = self.servers[port] { replacement.handler = server.replacementHandler }
            else { server.replacementHandler?.release() }
            server.replacementHandler = nil
        }
    }

    private func start(_ port: Int, callback: Callback? = nil) throws {
        let starters = callback.map { [$0] } ?? []
        if let server = stopping[port] { server.starters += starters; return }
        if let server = servers[port] {
            if server.ready { callback?.success("Server started on port \(port)") }
            else { server.starters += starters }
            return
        }
        let server = Server(try LocalHTTPServer(port: port, queue: queue, makeListener: makeListener))
        servers[port] = server
        server.starters = starters
        server.transport.onFailure = { [weak self, weak server] in
            guard let self, let server, self.servers[port] === server else { return }
            self.restart(port)
        }
        server.transport.onRequest = { [weak server] request, client in
            guard let server, let handler = server.handler else { client.respond(status: 503); return }
            server.pending[client.id] = (request, client)
            let cleanup = client.onClose
            client.onClose = { [weak server, weak client] in
                cleanup?()
                if let client { server?.pending.removeValue(forKey: client.id) }
            }
            var payload = request.payload
            payload["requestId"] = client.id
            handler.success(payload, keep: true)
        }
        server.transport.start { [weak self, weak server] result in
            guard let server else { return }
            let callbacks = server.starters
            server.starters.removeAll()
            switch result {
            case .success:
                server.ready = true
                for callback in callbacks { callback.success("Server started on port \(port)") }
            case .failure(let error):
                if self?.servers[port] === server { self?.stop(port) }
                for callback in callbacks { callback.error(error.localizedDescription) }
            }
        }
    }
}
