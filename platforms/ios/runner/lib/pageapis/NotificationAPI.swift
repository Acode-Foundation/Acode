import UIKit
import UserNotifications

/// Lets pages show notifications, now or at a later time.
@MainActor
final class NotificationAPI: PageAPI {
    private let questions: PageQuestions
    private var limit = NotificationLimit()

    init(questions: PageQuestions) { self.questions = questions }

    func handle(_ action: String, _ request: PageRequest) {
        Task {
            switch action {
            case "permission": request.reply(await permission(of: request.page))
            case "requestPermission": request.reply(await requestPermission(for: request.page))
            case "show": await add(request, at: nil)
            case "schedule": await add(request, at: Date(timeIntervalSince1970: (request.params["at"] as? Double ?? 0) / 1000))
            case "cancel":
                Reminders.cancel(Reminders.identifier(owner(of: request), request.text("reminder")))
                request.reply()
            case "getAll": request.reply(await Reminders.getAll(owner(of: request)))
            default: print("[NotificationAPI] Unknown action: \(action)")
            }
        }
    }

    func close() { questions.cancel() }

    private func add(_ request: PageRequest, at date: Date?) async {
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        guard isAllowed(request.page) == true, status == .authorized else {
            request.reject(.notAllowed("The user hasn't allowed notifications."))
            return
        }
        // Otherwise, pages could use reminders to show as many as they like
        let isSoon = (date?.timeIntervalSinceNow ?? 0) < NotificationLimit.period
        guard !isSoon || limit.count() else {
            request.reject(.init(name: "QuotaExceededError", message: "The page shows too many notifications."))
            return
        }
        do {
            try await Reminders.add(
                owner: owner(of: request), id: request.text("reminder"), title: request.text("title"),
                body: request.text("body"), at: date, link: request.page.app?.link)
            request.reply()
        } catch {
            request.reject(.init(name: "UnknownError", message: error.localizedDescription))
        }
    }

    /// What the page may do so far, without asking
    private func permission(of page: PageRequest.Page) async -> String {
        guard let isAllowed = isAllowed(page) else { return "default" }
        guard isAllowed else { return "denied" }
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .authorized: return "granted"
        case .denied: return "denied"
        default: return "default"
        }
    }

    private func requestPermission(for page: PageRequest.Page) async -> String {
        if isAllowed(page) == nil { _ = await questions.ask(question(for: page)) }
        guard let isAllowed = isAllowed(page) else { return "default" }
        guard isAllowed else { return "denied" }
        let granted = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        return granted == true ? "granted" : "denied"
    }

    /// Only iOS asks for the user's own apps.
    private func isAllowed(_ page: PageRequest.Page) -> Bool? {
        page.app != nil || page.isAcode ? true : questions.answer(to: question(for: page))
    }

    private func question(for page: PageRequest.Page) -> PageQuestions.Question {
        .init(site: page.site, text: "Allow \(page.name) to send you notifications?")
    }

    private func owner(of request: PageRequest) -> String { request.page.app?.id ?? request.page.site }
}
