import XCTest
import WebKit
@testable import runner

@MainActor
final class SafeAreaLayoutTests: BridgeTestCase {
    func testLandscapeBandsClearTheSideInsets() async throws {
        let webView = try await editorWebView()
        let scene = try XCTUnwrap(webView.window?.windowScene)
        _ = try await webView.callAsyncJavaScript("""
            window.safeAreaFile = new (acode.require('EditorFile'))('Safe area.txt', { text: 'safe area' });
            safeAreaFile.makeActive();
            """, arguments: [:], in: nil, contentWorld: .page)
        addTeardownBlock { @MainActor in
            _ = try? await webView.callAsyncJavaScript("await window.safeAreaFile.remove(true)", arguments: [:], in: nil, contentWorld: .page)
        }
        let original = scene.effectiveGeometry.interfaceOrientation
        addTeardownBlock { @MainActor in
            guard scene.effectiveGeometry.interfaceOrientation != original else { return }
            _ = try? await self.rotate(webView, scene, to: UIInterfaceOrientationMask(rawValue: 1 << original.rawValue))
        }
        let rotated = try await rotate(webView, scene, to: .landscapeRight)
        try XCTSkipUnless(rotated, "The scene did not rotate, as a resizable iPad window does not")
        let inset = try XCTUnwrap(webView.window).safeAreaInsets.right
        try XCTSkipIf(inset == 0, "This device has no side safe area in landscape")

        let result = try await webView.callAsyncJavaScript("""
            const probe = document.createElement('div');
            probe.style.paddingRight = 'env(safe-area-inset-right)';
            document.body.append(probe);
            const env = parseFloat(getComputedStyle(probe).paddingRight);
            probe.remove();
            const page = acode.require('page')('Safe area');
            app.append(page);
            const header = page.querySelector(':scope > header');
            const pageHeader = { left: header.offsetLeft, extra: header.offsetWidth - page.offsetWidth };
            page.remove();
            const paddingRight = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).paddingRight);
            return {
                env,
                rootHeader: paddingRight('#root > header'),
                editor: paddingRight('#root .cm-editor'),
                tabsOverflow: document.querySelector('#root .editor-pane-tabs').getBoundingClientRect().right - innerWidth,
                pageHeaderLeft: pageHeader.left,
                pageHeaderExtra: pageHeader.extra,
            };
            """, arguments: [:], in: nil, contentWorld: .page)
        let layout = try XCTUnwrap(result as? [String: Double])
        XCTAssertEqual(layout["env"] ?? 0, inset, accuracy: 1, "viewport-fit=cover is missing from index.html")
        XCTAssertEqual(layout["rootHeader"] ?? 0, inset, accuracy: 1)
        XCTAssertEqual(layout["editor"] ?? 0, inset, accuracy: 1)
        XCTAssertLessThanOrEqual(layout["tabsOverflow"] ?? .infinity, 1)
        XCTAssertEqual(layout["pageHeaderLeft"] ?? -1, 0, accuracy: 1)
        XCTAssertEqual(layout["pageHeaderExtra"] ?? -1, 0, accuracy: 1)
    }

    private func rotate(_ webView: WKWebView, _ scene: UIWindowScene, to orientation: UIInterfaceOrientationMask) async throws -> Bool {
        scene.requestGeometryUpdate(.iOS(interfaceOrientations: orientation))
        let landscape = !orientation.isDisjoint(with: .landscape)
        for _ in 0..<100 {
            if (try? await webView.evaluateJavaScript("innerWidth > innerHeight")) as? Bool == landscape { return true }
            try await Task.sleep(for: .milliseconds(50))
        }
        return false
    }
}
