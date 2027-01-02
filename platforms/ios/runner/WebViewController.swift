import UIKit
import WebKit
import GameController

final class WebViewController: UIViewController {
    private(set) var webView: WKWebView!
    let bridge = Bridge()
    private(set) var isKeyboardVisible = false
    private(set) var keyboardHeight: CGFloat = 0
    private(set) var fullscreen: WebFullscreen!
    private var contentTop: NSLayoutConstraint!
    private var contentBottom: NSLayoutConstraint!
    private var contentAboveKeyboard: NSLayoutConstraint!
    private(set) var bannerInsets = UIEdgeInsets.zero
    let keyboardAvoidingGuide = UILayoutGuide()
    private var avoidsKeyboard: NSLayoutConstraint!
    private var ignoresKeyboard: NSLayoutConstraint!
    var systemTopInset: CGFloat {
        let safeTop = view.safeAreaInsets.top
        let statusBar = view.window?.windowScene?.statusBarManager?.statusBarFrame.height ?? 0
        return prefersStatusBarHidden || statusBar == 0 ? safeTop : min(safeTop, statusBar)
    }
    var systemBottomInset: CGFloat {
        if isFullscreenLayout { return 0 }
        let safeBottom = view.safeAreaInsets.bottom
        if bannerInsets.bottom > 0 { return safeBottom }
        // Match the 8 pt below the 5 pt home indicator with 8 pt above it.
        return min(safeBottom, 21)
    }
    private var normalLayout: [NSLayoutConstraint] = []
    private var fullscreenLayout: [NSLayoutConstraint] = []
    var isFullscreenLayout: Bool { fullscreenLayout.first?.isActive == true }
    private var scrollObservation: NSKeyValueObservation?
    private var contextMenu: WebContextMenu?
    private var touchEnd: WebTouchEnd?
    private var pageAPIs: PageAPIs?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = SavedTheme.color ?? UIColor(named: "LaunchBackground")

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(AppURLSchemeHandler(), forURLScheme: "acode")

        let contentController = WKUserContentController()
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-acode-ui-testing") {
            SimulatorTestSupport.disableConsent(in: contentController)
        }
        #endif
        WebShadowCaret.install(on: contentController)
        contentController.addUserScript(reduceTransparencyScript())
        contentController.add(WeakScriptMessageHandler(bridge), name: "exec")
        config.userContentController = contentController
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.preferences.isElementFullscreenEnabled = true

        config.allowsInlineMediaPlayback = true
        webView = AppWebView(frame: .zero, configuration: config)
        contextMenu = WebContextMenu(webView: webView)
        touchEnd = WebTouchEnd(webView: webView)
        pageAPIs = PageAPIs(webView: webView, questions: PageQuestions { [weak self] in self })
        webView.navigationDelegate = self
        #if DEBUG
        webView.isInspectable = true
        #endif
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.isScrollEnabled = false
        webView.backgroundColor = view.backgroundColor
        webView.isOpaque = false

        let content = UIView()
        view.addSubview(content)
        content.addSubview(webView)
        content.translatesAutoresizingMaskIntoConstraints = false
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.keyboardLayoutGuide.usesBottomSafeArea = false
        view.addLayoutGuide(keyboardAvoidingGuide)
        // iPad apps on Mac report a keyboard guide inset with no on-screen keyboard.
        let keyboardTop = ProcessInfo.processInfo.isiOSAppOnMac
            ? view.safeAreaLayoutGuide.bottomAnchor : view.keyboardLayoutGuide.topAnchor
        avoidsKeyboard = keyboardAvoidingGuide.bottomAnchor.constraint(equalTo: keyboardTop)
        ignoresKeyboard = keyboardAvoidingGuide.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        NSLayoutConstraint.activate([
            keyboardAvoidingGuide.topAnchor.constraint(equalTo: view.topAnchor),
            keyboardAvoidingGuide.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            keyboardAvoidingGuide.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            avoidsKeyboard,
        ])
        contentTop = content.topAnchor.constraint(equalTo: view.topAnchor)
        contentAboveKeyboard = content.bottomAnchor.constraint(lessThanOrEqualTo: keyboardAvoidingGuide.bottomAnchor)
        contentBottom = content.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        contentBottom.priority = .defaultHigh
        normalLayout = [
            contentTop,
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            contentAboveKeyboard,
            contentBottom,
        ]
        fullscreenLayout = [
            content.topAnchor.constraint(equalTo: view.topAnchor),
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ]
        NSLayoutConstraint.activate(normalLayout)

        // The keyboard layout guide resizes the editor; WebKit scrolling would shift it twice.
        scrollObservation = webView.scrollView.observe(\.contentOffset, options: [.new]) { scrollView, _ in
            if scrollView.contentOffset != .zero {
                scrollView.contentOffset = .zero
            }
        }

        fullscreen = WebFullscreen(controller: self)
        bridge.setup(webView: webView, viewController: self)
        // Rules only cover requests made after they are added, so plugins must not start first.
        Task {
            await WebFirebaseAuth.install(on: contentController)
            webView.load(URLRequest(url: URL(string: "acode://localhost/")!))
        }
        observeKeyboard()

        NotificationCenter.default.addObserver(self, selector: #selector(appMovedToBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(appCameToForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(reduceTransparencyChanged), name: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil)
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        updateContentInsets()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        bridge.adsService?.banners.layout()
    }

    func setContentInsets(top: CGFloat, bottom: CGFloat) {
        guard bannerInsets.top != top || bannerInsets.bottom != bottom else { return }
        bannerInsets.top = top
        bannerInsets.bottom = bottom
        updateContentInsets()
        view.layoutIfNeeded()
    }

    private func updateContentInsets() {
        contentTop.constant = systemTopInset + bannerInsets.top
        contentAboveKeyboard.constant = -bannerInsets.bottom
        contentBottom.constant = -(bannerInsets.bottom + systemBottomInset)
    }

    func setFullscreenLayout(_ active: Bool) {
        NSLayoutConstraint.deactivate(active ? normalLayout : fullscreenLayout)
        NSLayoutConstraint.activate(active ? fullscreenLayout : normalLayout)
        setThemeType(themeType)
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
        view.layoutIfNeeded()
        bridge.adsService?.banners.layout()
    }

    @objc func appMovedToBackground() {
        let script = "document.dispatchEvent(new CustomEvent('appbackground'));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    @objc func appCameToForeground() {
        let script = "document.dispatchEvent(new CustomEvent('appforeground'));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    /// WebKit has no prefers-reduced-transparency.
    private func reduceTransparencyScript() -> WKUserScript {
        WKUserScript(
            source: "window.REDUCE_TRANSPARENCY=\(UIAccessibility.isReduceTransparencyEnabled);",
            injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }

    @objc private func reduceTransparencyChanged() {
        let script = reduceTransparencyScript()
        // Runs after the earlier script on the next load, so the page keeps the newer value.
        webView.configuration.userContentController.addUserScript(script)
        webView.evaluateJavaScript(script.source + "window.dispatchEvent(new Event('reducetransparencychange'));", completionHandler: nil)
    }

    private func observeKeyboard() {
        guard !ProcessInfo.processInfo.isiOSAppOnMac else { return }
        NotificationCenter.default.addObserver(
            self, selector: #selector(keyboardWillShow),
            name: UIResponder.keyboardWillChangeFrameNotification, object: nil
        )
        NotificationCenter.default.addObserver(
            self, selector: #selector(keyboardWillHide),
            name: UIResponder.keyboardWillHideNotification, object: nil
        )
        NotificationCenter.default.addObserver(
            self, selector: #selector(keyboardDidHide),
            name: UIResponder.keyboardDidHideNotification, object: nil
        )
    }

    @objc private func keyboardWillShow(_ notification: Notification) {
        guard let info = notification.userInfo,
              let frame = info[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
              let screen = view.window?.screen else { return }
        let localFrame = view.convert(frame, from: screen.coordinateSpace)
        let coveredHeight = view.bounds.intersection(localFrame).height
        if coveredHeight > 0 { setAvoidsKeyboard(true) }
        keyboardHeight = max(0, coveredHeight - systemBottomInset)
        isKeyboardVisible = keyboardHeight > 0
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('keyboardshow', { detail: { height: \(keyboardHeight) } }))", completionHandler: nil)
    }

    @objc private func keyboardWillHide(_ notification: Notification) {
        isKeyboardVisible = false
        keyboardHeight = 0
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('keyboardhide'))", completionHandler: nil)
    }

    /// iOS 26 can leave the keyboard guide above the bottom after a keyboard used over Acode.
    @objc private func keyboardDidHide(_ notification: Notification) {
        // The next keyboard can start to show before the last one is gone
        guard !isKeyboardVisible else { return }
        setAvoidsKeyboard(false)
    }

    private func setAvoidsKeyboard(_ avoids: Bool) {
        guard avoidsKeyboard.isActive != avoids else { return }
        NSLayoutConstraint.deactivate([avoids ? ignoresKeyboard : avoidsKeyboard])
        NSLayoutConstraint.activate([avoids ? avoidsKeyboard : ignoresKeyboard])
    }

    /// Follows the phone, like the launch screen, until a theme has been set.
    var themeType: String { chosenThemeType ?? (traitCollection.userInterfaceStyle == .light ? "light" : "dark") }
    private var chosenThemeType = SavedTheme.type

    override var preferredStatusBarStyle: UIStatusBarStyle {
        themeType == "light" ? .darkContent : .lightContent
    }

    var statusBarHidden = false {
        didSet { updateStatusBar() }
    }
    override var prefersStatusBarHidden: Bool { statusBarHidden || isFullscreenLayout }
    override var prefersHomeIndicatorAutoHidden: Bool { isFullscreenLayout }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { isFullscreenLayout ? .all : [] }

    var systemConfiguration: [String: Any] {
        let hardwareKeyboard = GCKeyboard.coalesced != nil
        return ["hardKeyboardHidden": hardwareKeyboard ? 1 : 2, "keyboardHidden": isKeyboardVisible ? 1 : 2,
                "keyboardHeight": keyboardHeight, "keyboard": hardwareKeyboard ? 2 : 1,
                "orientation": view.bounds.width > view.bounds.height ? 2 : 1,
                "navigation": 0, "navigationHidden": 2, "touchscreen": 3,
                "locale": Locale.current.identifier.replacingOccurrences(of: "_", with: "-"),
                "fontScale": UIFontMetrics.default.scaledValue(for: 17) / 17]
    }

    func setThemeType(_ type: String) {
        chosenThemeType = type
        (webView as? AppWebView)?.setKeyboardStyle(type == "light" ? .light : .dark)
        fullscreen?.updateControls()
        updateStatusBar()
    }

    /// The status bar frame only settles after the appearance update, so the top inset is laid out again once it has.
    private func updateStatusBar() {
        setNeedsStatusBarAppearanceUpdate()
        var vc: UIViewController? = parent
        while let current = vc {
            current.setNeedsStatusBarAppearanceUpdate()
            vc = current.parent
        }
        DispatchQueue.main.async { [weak self] in self?.viewIfLoaded?.setNeedsLayout() }
    }

    func setSystemBarColor(_ color: UIColor) {
        view.backgroundColor = color
        webView.backgroundColor = color
        view.window?.backgroundColor = color
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}

extension WebViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        bridge.reset()
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        if url.scheme == "acode" { return .allow }
        #if DEBUG
        if url.scheme == "http" || url.scheme == "https" { return .allow }
        #endif
        return .cancel
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        print("[WebView] didFailProvisionalNavigation: \(error)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        print("[WebView] didFail: \(error)")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        print("[WebView] didFinish loading: \(webView.url?.absoluteString ?? "nil")")
    }
}

// Prevents WKUserContentController from retaining the message handler (avoids memory leak).
final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var delegate: WKScriptMessageHandler?
    init(_ delegate: WKScriptMessageHandler) { self.delegate = delegate }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        delegate?.userContentController(controller, didReceive: message)
    }
}
