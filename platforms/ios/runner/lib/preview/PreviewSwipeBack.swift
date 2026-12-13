import UIKit
import WebKit

/// iPhones have no back button: a swipe from the left edge drags the preview
/// away and closes it, unless the page has its own history to go back through.
extension PreviewViewController: UIGestureRecognizerDelegate {
    private static let edgeWidth: CGFloat = 24
    private static let closeFraction: CGFloat = 0.35
    private static let closeVelocity: CGFloat = 500
    private static let settleDuration: TimeInterval = 0.25

    func installSwipeBack() {
        let gesture = UIPanGestureRecognizer(target: self, action: #selector(swipedBack))
        gesture.maximumNumberOfTouches = 1
        gesture.delegate = self
        view.addGestureRecognizer(gesture)
        webView.scrollView.panGestureRecognizer.require(toFail: gesture)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        touch.location(in: view).x <= Self.edgeWidth
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard !isClosed, presentedViewController == nil,
              let gesture = gestureRecognizer as? UIPanGestureRecognizer else { return false }
        let velocity = gesture.velocity(in: view)
        return velocity.x > abs(velocity.y)
    }

    @objc private func swipedBack(_ gesture: UIPanGestureRecognizer) {
        let width = view.bounds.width
        let offset = max(0, gesture.translation(in: view).x)
        let committed = offset > width * Self.closeFraction || gesture.velocity(in: view).x > Self.closeVelocity
        // WebKit can decline a history swipe. In that case follow the toolbar's Back action.
        if gesture.state == .began { swipeNavigatesBack = consoleVisible || webView.canGoBack }
        if swipeNavigatesBack {
            if gesture.state == .ended && committed { goBack() }
            return
        }
        switch gesture.state {
        case .began:
            view.endEditing(true)
            view.layer.shadowColor = UIColor.black.cgColor
            view.layer.shadowOpacity = 0.35
            view.layer.shadowRadius = 12
            view.layer.shadowOffset = CGSize(width: -8, height: 0)
        case .changed:
            view.transform = CGAffineTransform(translationX: offset, y: 0)
        case .ended where committed:
            UIView.animate(withDuration: Self.settleDuration, delay: 0, options: .curveEaseOut) {
                self.view.transform = CGAffineTransform(translationX: width, y: 0)
            } completion: { _ in
                self.dismissPreview(animated: false)
            }
        case .ended, .cancelled, .failed:
            UIView.animate(withDuration: Self.settleDuration, delay: 0, options: .curveEaseOut) {
                self.view.transform = .identity
            } completion: { _ in
                self.view.layer.shadowOpacity = 0
            }
        default:
            break
        }
    }
}
