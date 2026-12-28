import XCTest
import WebKit
@testable import runner

@MainActor
final class WebFirebaseAuthTests: BridgeTestCase {
    func testFirebaseAuthFrameScriptFailsWithoutBlockingOtherScripts() async throws {
        // Offline, the blocked script would fail even without the rule.
        let script = URL(string: "https://apis.google.com/js/api.js")!
        guard (try? await URLSession.shared.data(from: script)) != nil else {
            throw XCTSkip("apis.google.com is unreachable")
        }
        let webView = try await editorWebView()
        let results = try await webView.callAsyncJavaScript("""
            const load = src => new Promise(resolve => {
                const script = document.createElement('script');
                const settle = result => { script.remove(); resolve(result); };
                script.onload = () => settle('loaded');
                script.onerror = () => settle('failed');
                setTimeout(() => settle('pending'), 5000);
                script.src = src;
                document.head.append(script);
            });
            window.__iframefcb1 = window.otherCallback = () => {};
            return await Promise.all([
                load('https://apis.google.com/js/api.js?onload=__iframefcb1'),
                load('https://apis.google.com/js/api.js?onload=otherCallback'),
            ]);
            """, arguments: [:], in: nil, contentWorld: .page) as? [String]
        XCTAssertEqual(results, ["failed", "loaded"])
    }
}
