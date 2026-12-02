import XCTest
import WebKit
@testable import runner

@MainActor
final class WebTouchEndTests: XCTestCase {
    func testNativeConfigurationNeverInterferesWithOtherGesturesAndCoversAllFrames() {
        let view = WKWebView()
        let touchEnd = WebTouchEnd(webView: view)
        XCTAssertTrue(view.gestureRecognizers?.contains(touchEnd) == true)
        XCTAssertFalse(touchEnd.cancelsTouchesInView)
        XCTAssertFalse(touchEnd.delaysTouchesBegan)
        XCTAssertFalse(touchEnd.delaysTouchesEnded)
        XCTAssertFalse(touchEnd.canBePrevented(by: UIPanGestureRecognizer()))
        XCTAssertFalse(touchEnd.canPrevent(UIPanGestureRecognizer()))
        XCTAssertTrue(touchEnd.gestureRecognizer(touchEnd, shouldRecognizeSimultaneouslyWith: UILongPressGestureRecognizer()))
        let script = view.configuration.userContentController.userScripts.first { $0.source == WebTouchEnd.script }
        XCTAssertEqual(script?.injectionTime, .atDocumentStart)
        XCTAssertEqual(script?.isForMainFrameOnly, false)
        let preview = PreviewViewController(url: URL(string: "about:blank")!, theme: [:], console: false)
        XCTAssertTrue(preview.webView.configuration.userContentController.userScripts.contains { $0.source == WebTouchEnd.script })
    }

    func testNativeTouchEndCancelsOnlyUnreleasedTouchPointersIncludingFrames() async throws {
        let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 400, height: 600))
        let touchEnd = WebTouchEnd(webView: view)
        view.loadHTMLString("""
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <div id="held"></div><div id="released"></div><div id="host"></div>
            <iframe srcdoc="<div id='frame-held'></div>"></iframe>
            <script>
                window.cancels=[];
                document.getElementById('host').attachShadow({mode:'open'}).innerHTML='<div id="shadow-held"></div>';
                document.addEventListener('pointercancel',event=>cancels.push(event.composedPath()[0].id));
                window.down=(target,pointerId,type='pointerdown',view=window)=>target.dispatchEvent(new view.PointerEvent(type,{
                    bubbles:true,composed:true,pointerType:'touch',isPrimary:pointerId===1,pointerId,clientX:20,clientY:30}));
            </script>
            """, baseURL: nil)
        try await waitFor(view, "typeof window.down==='function' && !!document.querySelector('iframe').contentWindow.acodeNativeTouchEnd")
        _ = try await view.evaluateJavaScript("""
            down(document.getElementById('held'),1);
            down(document.getElementById('released'),2);
            down(document.getElementById('released'),2,'pointerup');
            down(document.getElementById('host').shadowRoot.getElementById('shadow-held'),3);
            const frame=document.querySelector('iframe').contentWindow;
            frame.cancels=[];
            frame.document.addEventListener('pointercancel',event=>frame.cancels.push(event.target.id));
            down(frame.document.getElementById('frame-held'),4,'pointerdown',frame);
            true;
            """)
        touchEnd.send()
        try await waitFor(view, "cancels.length===2 && document.querySelector('iframe').contentWindow.cancels.length===1")
        let cancels = try await view.evaluateJavaScript("cancels") as? [String]
        XCTAssertEqual(cancels, ["held", "shadow-held"])
        let frameCancels = try await view.evaluateJavaScript("document.querySelector('iframe').contentWindow.cancels") as? [String]
        XCTAssertEqual(frameCancels, ["frame-held"])
    }

    private func waitFor(_ view: WKWebView, _ expression: String) async throws {
        for _ in 0..<100 {
            if (try? await view.evaluateJavaScript(expression)) as? Bool == true { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTFail("WebView did not settle: \(expression)")
        throw NSError(domain: "WebTouchEndTests", code: 1)
    }
}
