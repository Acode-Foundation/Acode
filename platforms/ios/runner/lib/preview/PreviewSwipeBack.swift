import UIKit
import WebKit

/// iPhones have no back button: a swipe from the left edge drags the preview
/// away and closes it, unless the page has its own history to go back through.
extension PreviewViewController: UIGestureRecognizerDelegate {
    private static let closeFraction: CGFloat = 0.35
    private static let closeVelocity: CGFloat = 500
    private static let settleDuration: TimeInterval = 0.25

    func installSwipeBack() {
        let gesture = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swipedBack))
        gesture.edges = .left
        gesture.delegate = self
        view.addGestureRecognizer(gesture)
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        // The web view's own edge swipe walks back through history first, as in Safari.
        !isClosed && !webView.canGoBack && presentedViewController == nil
    }

    @objc private func swipedBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        let width = view.bounds.width
        let offset = max(0, gesture.translation(in: view).x)
        switch gesture.state {
        case .began:
            view.endEditing(true)
            view.layer.shadowColor = UIColor.black.cgColor
            view.layer.shadowOpacity = 0.35
            view.layer.shadowRadius = 12
            view.layer.shadowOffset = CGSize(width: -8, height: 0)
        case .changed:
            view.transform = CGAffineTransform(translationX: offset, y: 0)
        case .ended where offset > width * Self.closeFraction || gesture.velocity(in: view).x > Self.closeVelocity:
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
