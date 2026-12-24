import Network
import WebKit
import XCTest
@testable import runner

@MainActor
final class EmbeddedProxyTests: XCTestCase {
    func testRestartWaitsForCancellationAndFailureRetiresReadyListener() throws {
        let queue = DispatchQueue(label: "proxy.restart.test")
        var listeners: [TestHTTPListener] = []
        let proxy = EmbeddedProxyServer(queue: queue) { parameters in
            XCTAssertEqual(parameters.requiredLocalEndpoint, .hostPort(host: "127.0.0.1", port: 8158))
            let listener = TestHTTPListener(initialState: .setup)
            listeners.append(listener)
            return listener
        }
        let webView = WKWebView()
        XCTAssertTrue(proxy.startServer(port: 8158, webView: webView))
        for generation in 1...2 {
            XCTAssertFalse(proxy.hasServer(port: 8158))
            let listener = try XCTUnwrap(listeners.last)
            queue.sync { listener.stateUpdateHandler?(.ready) }
            XCTAssertTrue(proxy.hasServer(port: 8158))
            if generation == 1 {
                proxy.stopServer(port: 8158)
            } else {
                queue.sync { listener.stateUpdateHandler?(.failed(.posix(.ENETDOWN))) }
            }
            XCTAssertTrue(listener.cancelled)
            XCTAssertFalse(proxy.hasServer(port: 8158))
            XCTAssertTrue(proxy.startServer(port: 8158, webView: webView))
            XCTAssertEqual(listeners.count, generation)
            queue.sync { listener.stateUpdateHandler?(.cancelled) }
            XCTAssertEqual(listeners.count, generation + 1)
        }
        queue.sync { listeners.last?.stateUpdateHandler?(.ready) }
        XCTAssertTrue(proxy.hasServer(port: 8158))
        proxy.stopAll()
    }

    func testStopAllDiscardsQueuedRestart() throws {
        let queue = DispatchQueue(label: "proxy.reset.test")
        var listeners: [TestHTTPListener] = []
        let proxy = EmbeddedProxyServer(queue: queue) { _ in
            let listener = TestHTTPListener()
            listeners.append(listener)
            return listener
        }
        let webView = WKWebView()
        XCTAssertTrue(proxy.startServer(port: 8158, webView: webView))
        let first = try XCTUnwrap(listeners.first)
        proxy.stopAll()
        XCTAssertTrue(proxy.startServer(port: 8158, webView: webView))
        proxy.stopAll()
        queue.sync { first.stateUpdateHandler?(.cancelled) }
        XCTAssertEqual(listeners.count, 1)
        XCTAssertFalse(proxy.hasServer(port: 8158))
    }

    func testSamePortRestartsServeTheReplacementWebView() async throws {
        let proxy = EmbeddedProxyServer()
        defer { proxy.stopAll() }
        let port = Int.random(in: 49152...60000)
        let views = [WKWebView(), WKWebView()]
        let responder = ProxyResponder(proxy)
        for (index, view) in views.enumerated() {
            view.configuration.userContentController.add(responder, name: "respond")
            _ = try await view.evaluateJavaScript("""
                window.__acodeProxy = {httpRequest(id, method, path) {
                    webkit.messageHandlers.respond.postMessage([id, 'view-\(index)' + path]);
                }};
                true
                """)
        }
        for generation in 0...50 {
            let index = generation % views.count
            if generation > 0 {
                if generation.isMultiple(of: 2) { proxy.stopAll() }
                else { proxy.stopServer(port: port) }
            }
            XCTAssertTrue(proxy.startServer(port: port, webView: views[index]))
            let deadline = ContinuousClock.now + .seconds(3)
            while !proxy.hasServer(port: port) {
                guard ContinuousClock.now < deadline else { return XCTFail("Listener \(generation) never became ready") }
                try await Task.sleep(for: .milliseconds(5))
            }
            let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/\(generation)"))
            let (data, response) = try await URLSession.shared.data(for: URLRequest(url: url, timeoutInterval: 3))
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
            XCTAssertEqual(String(decoding: data, as: UTF8.self), "view-\(index)/\(generation)")
        }
    }
}

@MainActor
private final class ProxyResponder: NSObject, WKScriptMessageHandler {
    let proxy: EmbeddedProxyServer

    init(_ proxy: EmbeddedProxyServer) { self.proxy = proxy }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let fields = message.body as? [String], fields.count == 2 else { return XCTFail("Invalid proxy request") }
        let body = Data(fields[1].utf8)
        proxy.sendResponseStart(requestId: fields[0], status: 200, statusText: "OK", headersJson: "{}")
        proxy.sendResponseData(requestId: fields[0], chunkBase64: body.base64EncodedString(), index: 0)
        proxy.sendResponseEnd(requestId: fields[0])
    }
}
