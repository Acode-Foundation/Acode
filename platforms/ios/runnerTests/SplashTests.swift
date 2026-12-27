import XCTest
import WebKit
@testable import runner

@MainActor
final class SplashTests: BridgeTestCase {
    func testNativeBackgroundMatchesLaunchColorBeforeWebContentLoads() async throws {
        let restore = keepSavedTheme()
        defer { restore() }
        SavedTheme.clear()
        let controller = WebViewController()
        controller.loadViewIfNeeded()
        controller.webView.stopLoading()
        // Keep the fixture alive until native service initialization finishes.
        try await Task.sleep(for: .milliseconds(100))
        let launch = try XCTUnwrap(Bundle.main.infoDictionary?["UILaunchScreen"] as? [String: String])
        let color = try XCTUnwrap(UIColor(named: try XCTUnwrap(launch["UIColorName"])))
        for (style, hex) in [(UIUserInterfaceStyle.light, "#ffffff"), (.dark, "#20202c")] {
            let expected = try XCTUnwrap(UIColor(hexString: hex))
            let resolved = color.resolvedColor(with: UITraitCollection(userInterfaceStyle: style))
            XCTAssertEqual(resolved.cgColor.components, expected.cgColor.components)
        }
        XCTAssertEqual(controller.view.backgroundColor, color)
        XCTAssertEqual(controller.webView.backgroundColor, color)
        for (style, type) in [(UIUserInterfaceStyle.light, "light"), (.dark, "dark")] {
            controller.overrideUserInterfaceStyle = style
            controller.view.layoutIfNeeded()
            XCTAssertEqual(controller.themeType, type)
        }
    }

    func testSystemThemeForgetsTheSavedColor() {
        let restore = keepSavedTheme()
        defer { restore() }
        SavedTheme.save(["name": "Glass", "primaryColor": "#FFFFFF", "type": "light"])
        SavedTheme.save(["name": "System", "primaryColor": "#FFFFFF", "type": "light"])
        XCTAssertNil(SavedTheme.color)
        XCTAssertNil(SavedTheme.type)
    }

    func testHexColorsReadAlphaLastLikeCSS() throws {
        let color = try XCTUnwrap(UIColor(hexString: "#1E3C5AE6"))
        XCTAssertEqual(color, UIColor(red: 30.0 / 255, green: 60.0 / 255, blue: 90.0 / 255, alpha: 230.0 / 255))
    }

    func testPageKnowsWhetherTransparencyIsReduced() async throws {
        let webView = try await editorWebView()
        let reduced = try await webView.evaluateJavaScript("window.REDUCE_TRANSPARENCY") as? Bool
        XCTAssertEqual(reduced, UIAccessibility.isReduceTransparencyEnabled)
    }

    func testPageLearnsWhenTransparencyChanges() async throws {
        let webView = try await editorWebView()
        _ = try await webView.evaluateJavaScript("""
            window.REDUCE_TRANSPARENCY='stale';
            window.addEventListener('reducetransparencychange',()=>{window.changedTransparency=window.REDUCE_TRANSPARENCY},{once:true});true
            """)
        NotificationCenter.default.post(name: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil)
        let reported = try await webView.evaluateJavaScript("window.changedTransparency") as? Bool
        XCTAssertEqual(reported, UIAccessibility.isReduceTransparencyEnabled)
    }

    func testNativeBackgroundStartsInTheSavedThemeColor() async throws {
        let restore = keepSavedTheme()
        defer { restore() }
        SavedTheme.save(["primaryColor": "#FFFBF5", "type": "light"])
        SavedTheme.save(["primaryColor": "not a color", "type": "dark"])

        let controller = WebViewController()
        controller.loadViewIfNeeded()
        controller.webView.stopLoading()
        try await Task.sleep(for: .milliseconds(100))

        let expected = try XCTUnwrap(UIColor(hexString: "#FFFBF5"))
        XCTAssertEqual(controller.view.backgroundColor, expected)
        XCTAssertEqual(controller.webView.backgroundColor, expected)
        XCTAssertEqual(controller.preferredStatusBarStyle, .darkContent)
    }

    func testSplashUpdatesBothSafeAreasBeforeEditorStartup() async throws {
        let webView = try await editorWebView()
        var responder: UIResponder? = webView
        while responder != nil, !(responder is WebViewController) { responder = responder?.next }
        let controller = try XCTUnwrap(responder as? WebViewController)
        let originalColor = try await webView.evaluateJavaScript("localStorage.getItem('__primary_color')")
        let storage = String(data: try JSONSerialization.data(withJSONObject: [originalColor]), encoding: .utf8)!
        let scripts = webView.configuration.userContentController
        // WebKit's bridged array changes when scripts are removed; materialize a snapshot.
        let originalScripts = scripts.userScripts.map { $0 }
        defer {
            scripts.removeAllUserScripts()
            originalScripts.forEach(scripts.addUserScript)
            webView.evaluateJavaScript("const saved=\(storage)[0];if(saved===null)localStorage.removeItem('__primary_color');else localStorage.setItem('__primary_color',saved);") { _, _ in webView.reload() }
        }

        for saved in ["", "rgb(35, 39, 42)", "#ffffff"] {
            scripts.removeAllUserScripts()
            originalScripts.forEach(scripts.addUserScript)
            scripts.addUserScript(WKUserScript(source: """
                \(saved.isEmpty ? "localStorage.removeItem('__primary_color');" : "localStorage.setItem('__primary_color','\(saved)');")
                Object.defineProperty(window,'nativeReady',{configurable:true,get:()=>new Promise(()=>{}),set:()=>{}});
                """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            webView.reload()
            try await Task.sleep(for: .milliseconds(200))
            _ = try await appWebView()
            let result = try await webView.evaluateJavaScript("getComputedStyle(document.documentElement).backgroundColor")
            let background = try XCTUnwrap(result as? String)
            let components = background.split(whereSeparator: { !$0.isNumber && $0 != "." }).compactMap { Double($0) }
            let color = UIColor(red: components[0] / 255, green: components[1] / 255, blue: components[2] / 255, alpha: 1)
            for _ in 0..<50 {
                if controller.view.backgroundColor == color { break }
                try await Task.sleep(for: .milliseconds(20))
            }
            let loading = try await webView.evaluateJavaScript("document.body.classList.contains('loading')") as? Bool
            XCTAssertEqual(loading, true)
            XCTAssertEqual(controller.view.backgroundColor, color, saved)
            XCTAssertEqual(webView.backgroundColor, color, saved)
            XCTAssertEqual(webView.window?.backgroundColor, color, saved)
            let window = try XCTUnwrap(webView.window)
            let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
            }
            let screenshot = XCTAttachment(image: image)
            screenshot.name = "Splash \(saved.isEmpty ? "default" : saved)"
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }
    }

    private func keepSavedTheme() -> () -> Void {
        let keys = ["acode.theme.primaryColor", "acode.theme.type"]
        let saved = keys.map { UserDefaults.standard.object(forKey: $0) }
        return { zip(keys, saved).forEach { UserDefaults.standard.set($1, forKey: $0) } }
    }
}
