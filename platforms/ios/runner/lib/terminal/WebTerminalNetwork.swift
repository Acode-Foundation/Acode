import Foundation
import Network

/// Vivari's binary netRelay protocol. Only the session owner can upgrade a socket.
/// All callbacks, including LocalWebSocket's, run on the session queue.
final class WebTerminalNetwork {
    private enum Packet: UInt8 {
        case connect = 1, data, credit, close
        case listen = 16, unlisten, listening, accept, shutdown, connected, consumed
    }

    private final class Stream {
        let connection: NWConnection
        var reading = false
        var receivedEOF = false
        var finishing = false
        var sentEOF = false
        var sent: UInt32 = 0
        var acknowledged: UInt32 = 0
        var writes = 0
        var drained = 0

        init(_ connection: NWConnection) { self.connection = connection }
    }

    private let queue: DispatchQueue
    private var socket: LocalWebSocket?
    private var listeners: [UInt16: NWListener] = [:]
    private var rebinding = Set<UInt16>()
    private var streams: [UInt32: Stream] = [:]
    private var nextIncoming: UInt32 = 0x80000000
    var controlPort: UInt16?
    var onBindError: ((UInt16) -> Void)?

    init(queue: DispatchQueue) { self.queue = queue }

    // Keep the command server and this session's private control endpoints off the data bridge.
    static func permits(_ port: UInt16, controlPort: UInt16?) -> Bool {
        port != 8767 && port != TerminalServer.port && port != controlPort
    }

    func attach(_ socket: LocalWebSocket) {
        stop()
        self.socket = socket
        socket.onClose = { [weak self] in self?.stop() }
        socket.onMessage = { [weak self] data, text in
            guard !text, data.count >= 5, let type = Packet(rawValue: data[data.startIndex]) else { self?.stop(); return }
            let id: UInt32 = data.number(at: 1)
            self?.receive(type, id, data.dropFirst(5))
        }
    }

    func stop() {
        socket?.onClose = nil
        socket?.close()
        socket = nil
        for listener in listeners.values { listener.cancel() }
        listeners.removeAll()
        rebinding.removeAll()
        for stream in streams.values { stream.connection.cancel() }
        streams.removeAll()
    }

    private func receive(_ type: Packet, _ id: UInt32, _ payload: Data) {
        switch type {
        case .listen where id == 0 && payload.count == 3 && payload.last == 1: listen(payload.number(at: 0))
        case .unlisten where id == 0 && payload.count == 2:
            let port: UInt16 = payload.number(at: 0)
            rebinding.remove(port)
            listeners.removeValue(forKey: port)?.cancel()
        case .connect where id > 0 && id < 0x80000000 && streams[id] == nil:
            guard streams.count < 32, (4...258).contains(payload.count), payload.first == 1,
                  let name = String(data: payload.dropFirst(3), encoding: .utf8), !name.contains("\0"),
                  let port = NWEndpoint.Port(rawValue: payload.number(at: 1)), port.rawValue > 0,
                  Self.permits(port.rawValue, controlPort: controlPort) else { close(id, "ECONNREFUSED"); return }
            let host = name == "host.vivari.internal" ? "127.0.0.1" : name
            start(NWConnection(host: NWEndpoint.Host(host), port: port, using: .tcp), id, nil)
        case .close: streams.removeValue(forKey: id)?.connection.cancel()
        case .consumed where payload.count == 4:
            guard let stream = streams[id] else { return }
            let count: UInt32 = payload.number(at: 0)
            guard count &- stream.acknowledged <= stream.sent &- stream.acknowledged else { return }
            stream.acknowledged = count
            read(id, stream)
        case .shutdown, .data:
            guard let stream = streams[id], !stream.finishing else { return }
            let final = type == .shutdown
            guard payload.count <= 65536, final || stream.writes < 32 else { close(id, "ECONNRESET"); return }
            stream.finishing = final
            if !final { stream.writes += 1 }
            stream.connection.send(content: final ? nil : payload, contentContext: final ? .finalMessage : .defaultMessage,
                                   isComplete: true, completion: .contentProcessed { [weak self, weak stream] error in
                guard let self, let stream, streams[id] === stream else { return }
                if error != nil { close(id, "ECONNRESET"); return }
                if final {
                    stream.sentEOF = true
                    if stream.receivedEOF { close(id) }
                    return
                }
                // CONTINUE replaces the credit balance. Refill only after a whole window drains.
                stream.drained += 1
                if stream.drained == 32 {
                    stream.drained = 0
                    stream.writes = 0
                    send(.credit, id, Data(littleEndian: UInt32(32)))
                }
            })
        default: stop()
        }
    }

    private func listen(_ requested: UInt16, attempt: Int = 0) {
        // The kernel re-announces all listeners when the socket first opens.
        guard listeners[requested] == nil else { return }
        rebinding.remove(requested)
        guard listeners.count < 16, Self.permits(requested, controlPort: controlPort),
              let port = NWEndpoint.Port(rawValue: requested) else { bound(requested, nil); return }
        let options = NWParameters.tcp
        options.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: port)
        guard let listener = try? NWListener(using: options) else { bound(requested, nil); return }
        listeners[requested] = listener
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self, let listener, listeners[requested] === listener else { return }
            switch state {
            case .ready: bound(requested, listener.port?.rawValue)
            case .failed(let error), .waiting(let error):
                listeners.removeValue(forKey: requested)?.cancel()
                // Dev servers probe a port with listen and close before binding it.
                // A cancelled listener releases the port asynchronously.
                if case .posix(.EADDRINUSE) = error, attempt < 20 {
                    rebinding.insert(requested)
                    queue.asyncAfter(deadline: .now() + .milliseconds(50)) { [weak self] in
                        guard let self, socket != nil, rebinding.contains(requested) else { return }
                        listen(requested, attempt: attempt + 1)
                    }
                    return
                }
                bound(requested, nil)
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self, weak listener] connection in
            guard let self, let listener, listeners[requested] === listener, streams.count < 32 else {
                connection.cancel(); return
            }
            start(connection, nextIncoming, requested)
            nextIncoming = (nextIncoming &+ 1) | 0x80000000
        }
        listener.start(queue: queue)
    }

    private func bound(_ requested: UInt16, _ port: UInt16?) {
        send(.listening, 0, Data(littleEndian: requested) + Data([port == nil ? 0 : 1]) + Data(littleEndian: port ?? 0))
        if port == nil { onBindError?(requested) }
    }

    private func start(_ connection: NWConnection, _ id: UInt32, _ incoming: UInt16?) {
        let stream = Stream(connection)
        streams[id] = stream
        connection.stateUpdateHandler = { [weak self, weak stream] state in
            guard let self, let stream, streams[id] === stream else { return }
            switch state {
            case .ready:
                let remote = stream.connection.currentPath?.remoteEndpoint ?? stream.connection.endpoint
                let address = Data(remote.debugDescription.utf8)
                if let incoming { send(.accept, id, Data(littleEndian: incoming) + address) }
                else { send(.connected, id, address) }
                read(id, stream)
            case .failed(let error), .waiting(let error):
                switch error {
                case .dns: close(id, "ENOTFOUND")
                case .posix(.ETIMEDOUT): close(id, "ETIMEDOUT")
                case .posix(.ECONNREFUSED): close(id, "ECONNREFUSED")
                default: close(id, "ECONNRESET")
                }
            default: break
            }
        }
        connection.start(queue: queue)
    }

    private func read(_ id: UInt32, _ stream: Stream) {
        guard !stream.reading, !stream.receivedEOF, stream.sent &- stream.acknowledged < 32 else { return }
        stream.reading = true
        stream.connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self, weak stream] data, _, complete, error in
            guard let self, let stream, streams[id] === stream else { return }
            if let data, !data.isEmpty {
                stream.sent &+= 1
                send(.data, id, data)
            }
            stream.reading = false
            if error != nil { close(id, "ECONNRESET"); return }
            if complete {
                stream.receivedEOF = true
                send(.shutdown, id)
                if stream.sentEOF { close(id) }
            } else { read(id, stream) }
        }
    }

    private func close(_ id: UInt32, _ error: String? = nil) {
        streams.removeValue(forKey: id)?.connection.cancel()
        send(.close, id, Data([error == nil ? 2 : 3]) + Data((error ?? "").utf8))
    }

    private func send(_ type: Packet, _ id: UInt32, _ payload: Data = Data()) {
        socket?.send(Data([type.rawValue]) + Data(littleEndian: id) + payload)
    }
}

private extension Data {
    init<T: FixedWidthInteger>(littleEndian number: T) {
        self = Swift.withUnsafeBytes(of: number.littleEndian) { Data($0) }
    }

    func number<T: FixedWidthInteger>(at offset: Int) -> T {
        withUnsafeBytes { T(littleEndian: $0.loadUnaligned(fromByteOffset: offset, as: T.self)) }
    }
}
