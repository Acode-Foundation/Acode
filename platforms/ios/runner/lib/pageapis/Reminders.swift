import UserNotifications

/// Notifications of the apps and sites that pages belong to. Those of different owners have different IDs.
enum Reminders {
    private static var center: UNUserNotificationCenter { .current() }

    static func identifier(_ owner: String, _ id: String) -> String { "page\n\(owner)\n\(id)" }

    /// - Parameter date: When to show it, or nil for now
    static func add(owner: String, id: String, title: String, body: String, at date: Date?, link: String?) async throws {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = ["owner": owner, "id": id, "at": (date?.timeIntervalSince1970 ?? 0) * 1000]
        if let link { content.userInfo["link"] = link }
        // Shows even while a Focus is on, which suits only what the user set a time for
        if date != nil { content.interruptionLevel = .timeSensitive }
        // iOS refuses an interval of zero
        let trigger = date.map { UNTimeIntervalNotificationTrigger(timeInterval: max($0.timeIntervalSinceNow, 1), repeats: false) }
        try await center.add(UNNotificationRequest(identifier: identifier(owner, id), content: content, trigger: trigger))
    }

    static func cancel(_ identifiers: String...) { remove(identifiers) }

    /// Deletes the reminders of an app that is deleted.
    static func cancelAll(_ owner: String) async { remove(await requests(of: owner).map(\.identifier)) }

    static func getAll(_ owner: String) async -> [[String: Any]] {
        await requests(of: owner).map { request in
            let info = request.content.userInfo
            return ["id": info["id"] ?? "", "at": info["at"] ?? 0, "title": request.content.title, "body": request.content.body]
        }
    }

    /// What opens when the user taps a notification
    static func link(of content: UNNotificationContent) -> URL? {
        (content.userInfo["link"] as? String).flatMap(URL.init(string:))
    }

    private static func requests(of owner: String) async -> [UNNotificationRequest] {
        await center.pendingNotificationRequests().filter { $0.content.userInfo["owner"] as? String == owner }
    }

    private static func remove(_ identifiers: [String]) {
        center.removePendingNotificationRequests(withIdentifiers: identifiers)
        center.removeDeliveredNotifications(withIdentifiers: identifiers)
    }
}
