import OSLog
import SwiftUI
import UIKit
import WidgetKit

struct AppTile: View {
    let app: PinnedApp
    var iconSize: CGFloat = 46

    var body: some View {
        VStack(spacing: 4) {
            if let icon = UIImage(data: app.icon) {
                Image(uiImage: icon)
                    .resizable()
                    .widgetAccentedRenderingMode(.fullColor)
                    .frame(width: iconSize, height: iconSize)
                    .clipShape(.rect(cornerRadius: iconSize * 0.23, style: .continuous))
            }
            Text(app.title)
                .font(.caption2)
                .foregroundStyle(.primary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
    }
}

struct NoAppsView: View {
    var body: some View {
        Text("In Acode's app drawer, hold an app and choose “Add to home screen”.")
            .font(.footnote)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
    }
}

func readPinnedApps() -> [PinnedApp] {
    do {
        return try PinnedApps().load()
    } catch {
        Logger(subsystem: "app.acode.widget", category: "PinnedApps").error("Unable to read the apps: \(error)")
        return []
    }
}
