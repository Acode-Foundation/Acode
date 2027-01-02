import UIKit
import WidgetKit

/// Acode's widget, the only way to show apps on the home screen that iOS offers.
@MainActor
enum HomeScreenWidget {
    static func pin(_ options: [String: Any]) throws {
        guard let id = options["id"] as? String,
              let title = options["label"] as? String,
              let link = (options["uri"] as? String).flatMap(URL.init(string:)),
              let icon = (options["icon"] as? String).flatMap({ Data(base64Encoded: $0) }).flatMap(visiblePart)
        else { throw FileFailure(5) }
        let pluginId = options["pluginId"] as? String
        let app = PinnedApp(id: id, title: title, link: link, icon: icon, pluginId: pluginId)
        // Plugins add their apps again each time Acode starts
        if try PinnedApps().save(app) { reload() }
    }

    static func unpin(id: String) throws {
        try PinnedApps().remove(id: id)
        reload()
    }

    /// Tells how many apps the largest widget on the home screen shows, or 0 without one.
    static func room(_ callback: Callback) {
        WidgetCenter.shared.getCurrentConfigurations { result in
            switch result {
            case let .success(widgets): callback.success(widgets.map(\.family.appCount).max() ?? 0)
            case let .failure(error): callback.error(error.localizedDescription)
            }
        }
    }

    private static func reload() {
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Icons are drawn for Android, which shows the middle two thirds.
    private static func visiblePart(of icon: Data) -> Data? {
        guard let image = UIImage(data: icon)?.cgImage else { return nil }
        let bounds = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        let visible = bounds.insetBy(dx: bounds.width / 6, dy: bounds.height / 6)
        return image.cropping(to: visible).flatMap { UIImage(cgImage: $0).pngData() }
    }
}
