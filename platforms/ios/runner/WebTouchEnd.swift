import UIKit
import WebKit

/// When a native gesture (such as dragging a text selection handle) takes over a touch,
/// WebKit stops delivering its pointer events, so the page never sees pointerup or
/// pointercancel. This watches touches natively and, when the touch sequence ends,
/// cancels any touch pointer the page still believes is down.
final class WebTouchEnd: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private weak var webView: WKWebView?
    private var activeTouches = Set<UITouch>()

    init(webView: WKWebView) {
        self.webView = webView
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesEnded = false
        delegate = self
        webView.addGestureRecognizer(self)
        webView.configuration.userContentController.addUserScript(
            WKUserScript(source: Self.script, injectionTime: .atDocumentStart, forMainFrameOnly: false)
        )
    }

    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        // This recognizer is rarely reset, so drop touches whose end callback was missed;
        // one stale touch would otherwise silence it for the rest of the session.
        activeTouches = activeTouches.filter { [.began, .moved, .stationary].contains($0.phase) }
        activeTouches.formUnion(touches)
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        release(touches)
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        release(touches)
    }

    override func reset() {
        super.reset()
        activeTouches.removeAll()
    }

    func send() {
        webView?.evaluateJavaScript("window.acodeNativeTouchEnd?.()", completionHandler: nil)
    }

    private func release(_ touches: Set<UITouch>) {
        activeTouches.subtract(touches)
        guard activeTouches.isEmpty else { return }
        // Failing here would leave this recognizer unreset, and blind to the next tap,
        // while a multi-tap recognizer such as WebKit's double-tap is still pending.
        send()
    }

    static let script = """
        (() => {
            const messageType = 'acode-native-touchend';
            // WebKit can still deliver the real pointerup shortly after the native touch end.
            const settleDelay = 100;
            const active = new Map();
            const track = event => {
                if (event.pointerType !== 'touch') return;
                if (event.type === 'pointerdown') {
                    active.set(event.pointerId, {
                        target: event.composedPath()[0], isPrimary: event.isPrimary,
                        clientX: event.clientX, clientY: event.clientY
                    });
                    return;
                }
                const pointer = active.get(event.pointerId);
                if (!pointer) return;
                pointer.clientX = event.clientX;
                pointer.clientY = event.clientY;
            };
            document.addEventListener('pointerdown', track, true);
            document.addEventListener('pointermove', track, true);
            for (const type of ['pointerup', 'pointercancel'])
                document.addEventListener(type, event => active.delete(event.pointerId), true);
            const cancel = stale => {
                for (const [pointerId, pointer] of stale) {
                    if (active.get(pointerId) !== pointer) continue;
                    active.delete(pointerId);
                    const {target, isPrimary, clientX, clientY} = pointer;
                    (target.isConnected ? target : document).dispatchEvent(new PointerEvent('pointercancel', {
                        bubbles: true, composed: true, pointerId, pointerType: 'touch', isPrimary, clientX, clientY
                    }));
                }
            };
            const receive = () => {
                if (active.size) {
                    const stale = [...active];
                    setTimeout(() => cancel(stale), settleDelay);
                }
                for (let i = 0; i < frames.length; i++)
                    frames[i].postMessage({type: messageType}, '*');
            };
            window.acodeNativeTouchEnd = receive;
            window.addEventListener('message', event => {
                if (event.source === parent && event.data?.type === messageType)
                    receive();
            });
        })();
        """
}
