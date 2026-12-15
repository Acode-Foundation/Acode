import StoreKit

/// Shows the App Store review sheet. iOS decides whether it actually appears (at most three times a year).
final class ReviewService: BaseService {
    override func exec(action: String, args: [Any], callback: Callback) {
        guard action == "request" else {
            callback.error("Action '\(action)' not implemented"); return
        }
        DispatchQueue.main.async {
            guard let scene = self.viewController?.view.window?.windowScene else {
                callback.error("Review is unavailable"); return
            }
            AppStore.requestReview(in: scene)
            callback.success()
        }
    }
}
