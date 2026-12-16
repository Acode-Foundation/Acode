import WebKit

final class AppWebView: WKWebView {
    var nativeContextMenuDisabled = false {
        didSet { UIMenuSystem.context.setNeedsRebuild() }
    }

    override var inputAccessoryView: UIView? { nil }

    /// The keyboard takes its look from WebKit's content view, which holds the focus. The page's
    /// prefers-color-scheme follows the web view itself, so it keeps tracking the device's appearance.
    func setKeyboardStyle(_ style: UIUserInterfaceStyle) {
        let contentView = scrollView.subviews.first { NSStringFromClass(type(of: $0)).hasPrefix("WKContent") }
        contentView?.overrideUserInterfaceStyle = style
    }

    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        if nativeContextMenuDisabled && builder.system === UIMenuSystem.context {
            builder.replaceChildren(ofMenu: .root) { _ in [] }
        }
    }
}
