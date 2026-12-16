import Foundation

/// HTTP requests from this session's authenticated worker use the app's ephemeral transport.
final class WebTerminalHTTP {
    private struct Request: Decodable {
        let url: URL
        let method: String
        let headers: [String: String]
    }

    // getaddrinfo blocks a thread, so lookups past the cap wait for a free slot.
    private static let concurrentLookups = 8
    private static let queuedLookups = 256
    private let queue: DispatchQueue
    private let resolve: (String) -> [[String: Any]]
    private var active: [String: HTTPTransport] = [:]
    private var lookups = 0
    private var waitingLookups: [(host: String, client: LocalHTTPConnection)] = []
    var controlPort: UInt16?

    init(queue: DispatchQueue, resolve: @escaping (String) -> [[String: Any]] = WebTerminalHTTP.resolve) {
        self.queue = queue
        self.resolve = resolve
    }

    func stop() {
        for transport in active.values { transport.cancel() }
        active.removeAll()
        waitingLookups.removeAll()
    }

    // Vivari otherwise answers dns.lookup with loopback, even for public hosts.
    func lookup(_ request: LocalHTTPRequest, _ client: LocalHTTPConnection) {
        guard request.method == "POST", (1...253).contains(request.body.count),
              !request.body.contains(0), let host = String(data: request.body, encoding: .utf8) else {
            client.respond(status: 400); return
        }
        guard waitingLookups.count < Self.queuedLookups else { client.respond(status: 503); return }
        waitingLookups.append((host, client))
        startLookups()
    }

    private func startLookups() {
        while lookups < Self.concurrentLookups, !waitingLookups.isEmpty {
            let (host, client) = waitingLookups.removeFirst()
            guard !client.finished else { continue }
            lookups += 1
            DispatchQueue.global(qos: .userInitiated).async { [weak self, weak client, queue, resolve] in
                let addresses = resolve(host)
                let bytes = try? JSONSerialization.data(withJSONObject: addresses)
                queue.async { [weak self, weak client] in
                    client?.respond(status: addresses.isEmpty ? 404 : 200, headers: ["Cache-Control": "no-store"], body: bytes ?? Data())
                    guard let self else { return }
                    lookups -= 1
                    startLookups()
                }
            }
        }
    }

    static func resolve(_ host: String) -> [[String: Any]] {
        var hints = addrinfo()
        hints.ai_socktype = SOCK_STREAM
        var head: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, nil, &hints, &head) == 0, let first = head else { return [] }
        defer { freeaddrinfo(first) }
        var results = [[String: Any]]()
        var current = head
        while let item = current?.pointee, results.count < 32 {
            current = item.ai_next
            var address = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard item.ai_family == AF_INET || item.ai_family == AF_INET6,
                  getnameinfo(item.ai_addr, item.ai_addrlen, &address, socklen_t(address.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            results.append(["address": String(cString: address), "family": item.ai_family == AF_INET6 ? 6 : 4])
        }
        return results
    }

    func fetch(_ incoming: LocalHTTPRequest, _ client: LocalHTTPConnection) {
        guard active.count < 32 else { client.respond(status: 503); return }
        guard incoming.method == "POST",
              let json = incoming.headers["x-acode-request"]?.removingPercentEncoding,
              let spec = try? JSONDecoder().decode(Request.self, from: Data(json.utf8)),
              Self.allows(spec.url, controlPort),
              ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].contains(spec.method),
              incoming.body.isEmpty || !["GET", "HEAD"].contains(spec.method) else {
            client.respond(status: 400); return
        }
        var request = URLRequest(url: spec.url)
        request.httpMethod = spec.method
        request.httpShouldHandleCookies = false
        if !incoming.body.isEmpty { request.httpBody = incoming.body }
        for (key, value) in spec.headers {
            guard LocalHTTPParser.isToken(key), !value.utf8.contains(where: { $0 == 0 || $0 == 10 || $0 == 13 }) else {
                client.respond(status: 400); return
            }
            let name = key.lowercased()
            if ["host", "connection", "upgrade", "transfer-encoding", "content-length", "accept-encoding",
                "proxy-authorization", "cookie", "origin", "referer"].contains(name) || name.hasPrefix("x-acode-") { continue }
            request.setValue(value, forHTTPHeaderField: key)
        }
        let transport = HTTPTransport(request: request, followRedirects: true, connectTimeout: 300, readTimeout: 300)
        transport.allowRedirect = { [controlPort] in Self.allows($0, controlPort) }
        transport.onRedirect = { response, next in
            guard let previous = response.url, let to = next.url else { throw URLError(.badURL) }
            guard previous.scheme != to.scheme || previous.host != to.host || previous.port != to.port else { return }
            // A redirected cross-origin POST can carry credentials in its body and custom headers.
            guard next.httpMethod == "GET" || next.httpMethod == "HEAD" else { throw URLError(.badURL) }
            var clean = URLRequest(url: to)
            clean.httpMethod = next.httpMethod
            clean.httpShouldHandleCookies = false
            next = clean
        }
        let previousClose = client.onClose
        client.onClose = { [weak self, id = client.id] in
            self?.active.removeValue(forKey: id)?.cancel()
            previousClose?()
        }
        var started = false
        transport.onResponse = { [queue] response in
            let headers = try Self.responseHeaders(response)
            let length = response.value(forHTTPHeaderField: "Content-Encoding") == nil && spec.method != "HEAD"
                ? response.value(forHTTPHeaderField: "Content-Length").flatMap(UInt64.init) : nil
            started = true
            queue.async { client.startResponse(status: 200, headers: headers, length: length) }
        }
        transport.onData = { [queue, weak transport] bytes in
            guard let transport else { return }
            transport.setPaused(true)
            queue.async {
                client.send(bytes) { transport.queue.async { transport.setPaused(false) } }
            }
        }
        transport.onComplete = { [weak self, queue] error in
            let sentHeaders = started
            queue.async { [weak self] in
                guard self?.active.removeValue(forKey: client.id) != nil else { client.cancel(); return }
                if !sentHeaders { client.respond(status: 502) }
                else if error != nil { client.cancel() }
                else { client.end() }
            }
        }
        active[client.id] = transport
        transport.start()
    }

    private static func allows(_ url: URL, _ controlPort: UInt16?) -> Bool {
        guard ["http", "https"].contains(url.scheme?.lowercased()), url.host?.isEmpty == false,
              url.user == nil, url.password == nil else { return false }
        guard let port = url.port else { return true }
        return (1...65535).contains(port) && WebTerminalNetwork.permits(UInt16(port), controlPort: controlPort)
    }

    /// Return metadata as data. Remote Set-Cookie, Location or policy headers must not apply to the local origin.
    private static func responseHeaders(_ response: HTTPURLResponse) throws -> [String: String] {
        var headers: [String: String] = [:]
        for (key, value) in response.allHeaderFields {
            let name = String(describing: key).lowercased()
            if !["set-cookie", "set-cookie2", "content-encoding", "content-length", "transfer-encoding", "connection"].contains(name) {
                headers[name] = String(describing: value)
            }
        }
        let meta: [String: Any] = ["status": response.statusCode, "headers": headers]
        let encoded = try JSONSerialization.data(withJSONObject: meta)
        guard let header = String(decoding: encoded, as: UTF8.self).addingPercentEncoding(withAllowedCharacters: .alphanumerics),
              header.utf8.count <= 48 * 1024 else { throw URLError(.cannotParseResponse) }
        return ["X-Acode-Response": header, "Content-Type": "application/octet-stream",
                "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"]
    }
}
