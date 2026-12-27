import UIKit

/// The last app theme, so a cold start opens in its color instead of the default splash.
enum SavedTheme {
    private static let colorKey = "acode.theme.primaryColor"
    private static let typeKey = "acode.theme.type"

    static var color: UIColor? {
        UserDefaults.standard.string(forKey: colorKey).flatMap(UIColor.init(hexString:))
    }

    static var type: String? {
        UserDefaults.standard.string(forKey: typeKey)
    }

    static func save(_ theme: [String: Any]) {
        // System follows the phone, which may switch between light and dark while the app is closed.
        if theme["name"] as? String == "System" { return clear() }
        guard let color = theme["primaryColor"] as? String, UIColor(hexString: color) != nil,
              let type = theme["type"] as? String else { return }
        UserDefaults.standard.set(color, forKey: colorKey)
        UserDefaults.standard.set(type, forKey: typeKey)
    }

    static func clear() {
        UserDefaults.standard.removeObject(forKey: colorKey)
        UserDefaults.standard.removeObject(forKey: typeKey)
    }
}
