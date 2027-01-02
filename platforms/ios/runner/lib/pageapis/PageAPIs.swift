import UIKit
import WebKit

/// Gives the pages of a web view the APIs whose JavaScript side is `src/pageApis`.
@MainActor
final class PageAPIs: NSObject, WKScriptMessageHandler {
    private static let portName = "acodePage"
    private static let script: String? = {
        let file = Bundle.main.bundleURL.appendingPathComponent("bundle/build/pageApis.js")
        let script = try? String(contentsOf: file, encoding: .utf8)
        if script == nil { print("[PageAPIs] The script is missing") }
        return script
    }()
    private weak var webView: WKWebView?
    private let owner: PageOwner?
    private let ownerName: String?
    private let apis: [String: PageAPI]
    /// Counts the pages, so that an answer for an earlier one isn't sent to the next
    private var pageCount = 0

    /// Applies to the pages that load afterwards.
    /// - Parameters:
    ///   - ownerName: The title of the app that the user made, if the page is one
    ///   - questions: Asks the user, one question at a time
    init(webView: WKWebView, owner: PageOwner? = nil, ownerName: String? = nil, questions: PageQuestions) {
        self.webView = webView
        self.owner = owner
        self.ownerName = ownerName
        apis = [
            "bluetooth": WebBluetooth(presenter: questions.presenter),
            "notifications": NotificationAPI(questions: questions),
            "wifi": WifiAPI(),
        ]
        super.init()
        guard let script = Self.script else { return }
        let content = webView.configuration.userContentController
        content.add(WeakScriptMessageHandler(self), name: Self.portName)
        content.addUserScript(WKUserScript(source: createPortScript() + script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let text = message.body as? String,
              let params = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let action = params["action"] as? String else { return }
        if action == "reset" { close() }
        let sender = pageCount
        let request = PageRequest(params, page: describe(message.frameInfo.securityOrigin)) { [weak self] answer in
            guard let self, self.pageCount == sender else { return }
            self.send(answer)
        }
        guard let request else { return }
        if action == "reset" { request.reply(); return }
        guard message.frameInfo.securityOrigin.isSecure else {
            request.reject(.notAllowed("Only secure pages can use this."))
            return
        }
        let parts = action.split(separator: ".").map(String.init)
        guard parts.count == 2 else { return }
        apis[parts[0]]?.handle(parts[1], request)
    }

    /// Ends what the page does.
    func close() {
        pageCount += 1
        for api in apis.values { api.close() }
    }

    private func describe(_ origin: WKSecurityOrigin) -> PageRequest.Page {
        // The app's page can lead to websites, which are on their own again
        PageRequest.Page(
            site: origin.site,
            name: origin.isLocal ? ownerName ?? origin.host : origin.host,
            app: origin.isLocal ? owner : nil,
            isAcode: origin.protocol == "acode")
    }

    private func send(_ message: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        webView?.callAsyncJavaScript(
            "window.\(Self.portName)?.onmessage?.({ data })",
            arguments: ["data": String(decoding: data, as: UTF8.self)], in: nil, in: .page)
    }

    /// Looks to the page like the object that Android's WebView adds.
    private func createPortScript() -> String {
        let features = apis.keys.sorted().map { "\"\($0)\"" }.joined(separator: ",")
        return """
            window.\(Self.portName)={onmessage:null,postMessage:message=>window.webkit.messageHandlers.\(Self.portName).postMessage(message)};
            window.acodePageFeatures=[\(features)];

            """
    }
}
