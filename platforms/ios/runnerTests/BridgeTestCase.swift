import XCTest
import WebKit
@testable import runner

@MainActor
class BridgeTestCase: XCTestCase {
    // Hosted simulators can take over 30 seconds to launch a WebContent process.
    let pageLoadTimeoutSeconds = 60

    override func setUp() async throws {
        let webView = try await appWebView()
        let marker = "iosConsentFixture"
        let scripts = webView.configuration.userContentController
        guard !scripts.userScripts.contains(where: { $0.source.contains(marker) }) else { return }
        SimulatorTestSupport.disableConsent(in: scripts)
        try await reloadWebView(webView)
    }

    // Dialogs and pages left by a failed test would break its retries and every later test.
    override func tearDown() async throws {
        // hasSucceeded stays false until the run stops, which is after tearDown.
        guard let testRun, testRun.totalFailureCount > 0 else { return }
        let webView = try await appWebView()
        let controller = try webViewController(for: webView)
        if controller.presentedViewController != nil {
            await withCheckedContinuation { continuation in
                controller.dismiss(animated: false) { continuation.resume() }
            }
        }
        try await reloadWebView(webView)
        _ = try await editorWebView()
    }

    func appWebView() async throws -> WKWebView {
        // Cold hosted simulators can take close to a minute to finish the first page load.
        let deadline = ContinuousClock.now + .seconds(90)
        while ContinuousClock.now < deadline {
            for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
                for window in scene.windows {
                    if let webView = findWebView(window), webView.url?.scheme == "acode", !webView.isLoading,
                       (try? await webView.evaluateJavaScript("!!window.Bridge")) as? Bool == true { return webView }
                }
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw NSError(domain: "AcodeTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "App WebView not mounted"])
    }

    func webViewController(for webView: WKWebView) throws -> WebViewController {
        var responder: UIResponder? = webView
        while responder != nil, !(responder is WebViewController) { responder = responder?.next }
        return try XCTUnwrap(responder as? WebViewController)
    }

    func editorWebView() async throws -> WKWebView {
        let webView = try await appWebView()
        let deadline = ContinuousClock.now + .seconds(pageLoadTimeoutSeconds)
        while ContinuousClock.now < deadline {
            if (try? await webView.evaluateJavaScript("!!window.acode && !!window.editorManager && !document.body.classList.contains('loading')")) as? Bool == true { return webView }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw NSError(domain: "AcodeTests", code: 2, userInfo: [NSLocalizedDescriptionKey: "Editor startup did not finish"])
    }

    func reloadWebView(_ webView: WKWebView) async throws {
        let marker = UUID().uuidString
        _ = try await webView.evaluateJavaScript("window.iosTestReloadMarker='\(marker)'")
        webView.reload()
        let deadline = ContinuousClock.now + .seconds(pageLoadTimeoutSeconds)
        while ContinuousClock.now < deadline {
            if !webView.isLoading,
               (try? await webView.evaluateJavaScript("window.iosTestReloadMarker!=='\(marker)' && !!window.Bridge")) as? Bool == true { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw NSError(domain: "AcodeTests", code: 3, userInfo: [NSLocalizedDescriptionKey: "App WebView did not finish reloading"])
    }

    private func findWebView(_ view: UIView) -> WKWebView? {
        if let webView = view as? WKWebView, webView.url?.scheme == "acode" { return webView }
        for child in view.subviews { if let found = findWebView(child) { return found } }
        return nil
    }
}
