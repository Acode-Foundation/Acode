import UIKit
import WebKit

/// Asks the user what pages may do. iOS asks only once for all of Acode, so each site asks too,
/// and keeps its answers until the web view closes.
@MainActor
final class PageQuestions {
    let presenter: () -> UIViewController?
    private var answers: [Question: Bool] = [:]
    private weak var alert: UIAlertController?
    private var lastQuestion: Task<Bool?, Never>?
    /// Counts the cancellations, so that questions that still wait then aren't asked
    private var cancelCount = 0

    struct Question: Hashable {
        let site: String
        let text: String
    }

    init(presenter: @escaping () -> UIViewController?) { self.presenter = presenter }

    /// What the user answered before
    func answer(to question: Question) -> Bool? { answers[question] }

    /// Waits for the questions before it.
    /// - Returns: nil if the user couldn't be asked
    func ask(_ question: Question) async -> Bool? {
        let (previous, count) = (lastQuestion, cancelCount)
        let task = Task { () -> Bool? in
            _ = await previous?.value
            guard cancelCount == count else { return nil }
            if answers[question] == nil { answers[question] = await show(question.text) }
            return answers[question]
        }
        lastQuestion = task
        return await task.value
    }

    /// The page no longer waits for an answer.
    func cancel() {
        cancelCount += 1
        alert?.dismiss(animated: false)
    }

    private func show(_ text: String) async -> Bool? {
        guard let presenter = presenter(), presenter.presentedViewController == nil else { return nil }
        return await withCheckedContinuation { continuation in
            let alert = AnsweredAlert(title: nil, message: text, preferredStyle: .alert)
            alert.onAnswer = { continuation.resume(returning: $0) }
            alert.addAction(UIAlertAction(title: "Don’t Allow", style: .cancel) { [weak alert] _ in alert?.answer(false) })
            alert.addAction(UIAlertAction(title: "Allow", style: .default) { [weak alert] _ in alert?.answer(true) })
            self.alert = alert
            presenter.present(alert, animated: true)
        }
    }
}

extension WKSecurityOrigin {
    /// Such as `https://example.com`
    var site: String { "\(self.protocol)://\(host)" + (port == 0 ? "" : ":\(port)") }

    /// Whether nobody could change the page on its way
    var isSecure: Bool { ["https", "acode"].contains(self.protocol) || isLocal || host == "localhost" }

    /// Whether Acode serves the page, as it does with the apps that the user makes
    var isLocal: Bool { host == "127.0.0.1" }
}

/// Answers even if it goes away without the user's answer, as when the page closes.
private final class AnsweredAlert: UIAlertController {
    var onAnswer: ((Bool?) -> Void)?

    func answer(_ value: Bool?) {
        onAnswer?(value)
        onAnswer = nil
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // The action that the user chose runs right after this
        DispatchQueue.main.async { self.answer(nil) }
    }
}
