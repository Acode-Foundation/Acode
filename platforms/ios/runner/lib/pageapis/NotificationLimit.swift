import Foundation

/// Keeps a page from filling the user's notifications, which all look like Acode's.
struct NotificationLimit {
    static let maxCount = 10
    static let period: TimeInterval = 60
    private var times: [Date] = []

    /// Counts a notification.
    /// - Returns: false if the page has shown too many
    mutating func count(at now: Date = .now) -> Bool {
        times.removeAll { now.timeIntervalSince($0) >= Self.period }
        guard times.count < Self.maxCount else { return false }
        times.append(now)
        return true
    }
}
