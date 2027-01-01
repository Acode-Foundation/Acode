import WebKit

/// Firebase Auth waits for a Google script that throws on any page outside a fixed list of URL
/// schemes. On acode:// that wait never ends, so sign-in never starts. Failing the request makes
/// Firebase continue without its popup helper.
enum WebFirebaseAuth {
    static let identifier = "firebase-auth-frame"
    static let rules = #"""
        [{
            "trigger": {
                "url-filter": "^https://apis\\.google\\.com/js/api\\.js\\?onload=__iframefcb",
                "resource-type": ["script"],
                "load-context": ["top-frame"]
            },
            "action": {"type": "block"}
        }]
        """#

    @MainActor
    static func install(on controller: WKUserContentController) async {
        do {
            let list = try await WKContentRuleListStore.default().compileContentRuleList(
                forIdentifier: identifier, encodedContentRuleList: rules
            )
            if let list { controller.add(list) }
        } catch {
            print("[WebFirebaseAuth] could not compile rules: \(error)")
        }
    }
}
