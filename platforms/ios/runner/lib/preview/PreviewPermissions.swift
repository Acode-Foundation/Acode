import WebKit

/// WebKit asks for the page's address, which tells the user nothing about an app of their own.
extension PreviewViewController {
    func webView(
        _ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType
    ) async -> WKPermissionDecision {
        switch type {
        case .camera: await decide("camera", for: origin)
        case .microphone: await decide("microphone", for: origin)
        default: await decide("camera and microphone", for: origin)
        }
    }

    @available(iOS 27.0, *)
    func webView(
        _ webView: WKWebView, requestGeolocationPermissionFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo
    ) async -> WKPermissionDecision {
        await decide("location", for: origin)
    }

    private func decide(_ access: String, for origin: WKSecurityOrigin) async -> WKPermissionDecision {
        guard let pageOwner, pageOwner.owns(origin), let name = pageOwner.name else { return .prompt }
        let question = PageQuestions.Question(site: origin.site, text: "Allow \(name) to use your \(access)?")
        return await questions.ask(question) == true ? .grant : .deny
    }
}
