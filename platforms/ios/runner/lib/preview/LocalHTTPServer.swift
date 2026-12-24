import Foundation
import Network

protocol LocalHTTPListener: AnyObject {
    var port: NWEndpoint.Port? { get }
    var newConnectionHandler: (@Sendable (NWConnection) -> Void)? { get set }
    var stateUpdateHandler: (@Sendable (NWListener.State) -> Void)? { get set }
    func start(queue: DispatchQueue)
    func cancel()
}

extension NWListener: LocalHTTPListener {}

final class LocalHTTPServer {
    typealias ListenerFactory = (NWParameters) throws -> LocalHTTPListener
    static let makeListener: ListenerFactory = { try NWListener(using: $0) }
    // NWListener.newConnectionLimit counts down over the listener's lifetime.
    private static let maxConcurrentHTTPClients = 64

    private enum State { case active, stopping, stopped }
    private let listener: LocalHTTPListener
    private let queue: DispatchQueue
    private var connections: [String: LocalHTTPConnection] = [:]
    private var ready: ((Result<Int, Error>) -> Void)?
    private var state = State.active
    private var stopCallbacks: [() -> Void] = []
    var onRequest: ((LocalHTTPRequest, LocalHTTPConnection) -> Void)?
    var onFailure: (() -> Void)?

    init(port: Int, queue: DispatchQueue, makeListener: ListenerFactory = LocalHTTPServer.makeListener) throws {
        guard (0...65535).contains(port), let endpoint = NWEndpoint.Port(rawValue: UInt16(port)) else { throw LocalHTTPError(400) }
        self.queue = queue
        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true
        // A port passed to `on:` as well as in requiredLocalEndpoint fails with EINVAL.
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: endpoint)
        listener = try makeListener(parameters)
    }

    func start(_ completion: @escaping (Result<Int, Error>) -> Void) {
        ready = completion
        listener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready where self.state == .active:
                let startup = self.ready
                self.ready = nil
                startup?(.success(Int(self.listener.port!.rawValue)))
            case .failed(let error) where self.state == .active:
                let startup = self.ready
                self.ready = nil
                if let startup { startup(.failure(error)) }
                else { self.onFailure?() }
                self.stop()
            case .cancelled:
                self.state = .stopped
                let callbacks = self.stopCallbacks
                self.stopCallbacks.removeAll()
                for callback in callbacks { callback() }
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] transport in
            guard let self, self.state == .active, self.connections.count < Self.maxConcurrentHTTPClients else {
                transport.cancel()
                return
            }
            let client = LocalHTTPConnection(transport, queue: self.queue)
            self.connections[client.id] = client
            client.onClose = { [weak self, weak client] in if let client { self?.connections.removeValue(forKey: client.id) } }
            client.onRequest = { [weak self, weak client] request in
                guard let client else { return }
                self?.onRequest?(request, client)
            }
            client.start()
        }
        listener.start(queue: queue)
    }

    func stop(_ completion: (() -> Void)? = nil) {
        if state == .stopped { completion?(); return }
        if let completion { stopCallbacks.append(completion) }
        guard state == .active else { return }
        state = .stopping
        ready?(.failure(URLError(.cancelled))); ready = nil
        listener.cancel()
        let active = Array(connections.values)
        connections.removeAll()
        for client in active { client.cancel() }
    }
}
