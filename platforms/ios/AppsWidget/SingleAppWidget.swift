import SwiftUI
import WidgetKit

/// Shows one app, because iOS opens only a single link from the smallest size.
struct SingleAppWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "SingleApp", intent: ChooseAppIntent.self, provider: SingleAppProvider()) { entry in
            SingleAppView(app: entry.app)
                .containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("App")
        .description("Open one app of Acode's app drawer.")
        .supportedFamilies([.systemSmall])
    }
}

struct SingleAppEntry: TimelineEntry {
    let date = Date()
    let app: PinnedApp?
}

struct SingleAppProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> SingleAppEntry {
        SingleAppEntry(app: nil)
    }

    func snapshot(for intent: ChooseAppIntent, in context: Context) async -> SingleAppEntry {
        entry(for: intent)
    }

    func timeline(for intent: ChooseAppIntent, in context: Context) async -> Timeline<SingleAppEntry> {
        Timeline(entries: [entry(for: intent)], policy: .never)
    }

    private func entry(for intent: ChooseAppIntent) -> SingleAppEntry {
        let apps = readPinnedApps()
        guard let id = intent.app?.id else { return SingleAppEntry(app: apps.first) }
        return SingleAppEntry(app: apps.first { $0.id == id })
    }
}

struct SingleAppView: View {
    let app: PinnedApp?

    var body: some View {
        if let app {
            AppTile(app: app, iconSize: 72).widgetURL(app.link)
        } else {
            NoAppsView()
        }
    }
}
