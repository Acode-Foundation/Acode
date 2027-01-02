import SwiftUI
import WidgetKit

/// Shows the apps that the user put on the home screen.
struct AppGridWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AppGrid", provider: AppGridProvider()) { entry in
            AppGridView(apps: entry.apps)
                .containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Apps")
        .description("Open the apps of Acode's app drawer.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct AppGridEntry: TimelineEntry {
    let date = Date()
    let apps: [PinnedApp]
}

struct AppGridProvider: TimelineProvider {
    func placeholder(in context: Context) -> AppGridEntry {
        AppGridEntry(apps: [])
    }

    func getSnapshot(in context: Context, completion: @escaping (AppGridEntry) -> Void) {
        completion(AppGridEntry(apps: readPinnedApps()))
    }

    /// Acode asks for a new timeline when the apps change.
    func getTimeline(in context: Context, completion: @escaping (Timeline<AppGridEntry>) -> Void) {
        completion(Timeline(entries: [AppGridEntry(apps: readPinnedApps())], policy: .never))
    }
}

struct AppGridView: View {
    @Environment(\.widgetFamily) private var family
    let apps: [PinnedApp]

    var body: some View {
        if apps.isEmpty {
            NoAppsView()
        } else {
            Grid(horizontalSpacing: 12, verticalSpacing: 8) {
                ForEach(0 ..< family.appRows, id: \.self) { row in
                    GridRow {
                        ForEach(0 ..< WidgetFamily.appColumns, id: \.self) { column in
                            tile(at: row * WidgetFamily.appColumns + column)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func tile(at index: Int) -> some View {
        if apps.indices.contains(index) {
            Link(destination: apps[index].link) { AppTile(app: apps[index]) }
        } else {
            Color.clear
        }
    }
}
