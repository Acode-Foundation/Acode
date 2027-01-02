import UIKit

/// Shortcuts in the menu of the Acode icon on the home screen. iOS doesn't let an app
/// put icons of its own there.
@MainActor
enum HomeScreenShortcuts {
    /// iOS shows no more than four.
    private static let limit = 4
    private static let linkKey = "uri"

    /// Puts the newest shortcut first, in place of an older one with the same id.
    static func add(id: String, label: String, uri: String) {
        let shortcut = create(id: id, label: label, uri: uri)
        UIApplication.shared.shortcutItems = Array(([shortcut] + others(than: id)).prefix(limit))
    }

    static var ids: [String] { (UIApplication.shared.shortcutItems ?? []).map(\.type) }

    /// Changes a shortcut that is in the menu, which keeps its place.
    static func update(id: String, label: String, uri: String) {
        UIApplication.shared.shortcutItems = UIApplication.shared.shortcutItems?.map { item in
            item.type == id ? create(id: id, label: label, uri: uri) : item
        }
    }

    static func remove(id: String) {
        UIApplication.shared.shortcutItems = others(than: id)
    }

    @discardableResult
    static func open(_ shortcut: UIApplicationShortcutItem) -> Bool {
        guard let link = shortcut.userInfo?[linkKey] as? String, let url = URL(string: link) else { return false }
        IncomingLinks.shared.receive(url)
        return true
    }

    private static func create(id: String, label: String, uri: String) -> UIApplicationShortcutItem {
        UIApplicationShortcutItem(
            type: id,
            localizedTitle: label,
            localizedSubtitle: nil,
            icon: UIApplicationShortcutIcon(systemImageName: "square.grid.2x2"),
            userInfo: [linkKey: uri as NSString]
        )
    }

    private static func others(than id: String) -> [UIApplicationShortcutItem] {
        (UIApplication.shared.shortcutItems ?? []).filter { $0.type != id }
    }
}

/// SwiftUI doesn't report a shortcut that is tapped while Acode is running.
final class ShortcutSceneDelegate: NSObject, UIWindowSceneDelegate {
    func windowScene(
        _ windowScene: UIWindowScene,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        completionHandler(HomeScreenShortcuts.open(shortcutItem))
    }
}
