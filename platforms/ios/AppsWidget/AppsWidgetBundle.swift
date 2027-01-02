import SwiftUI
import WidgetKit

@main
struct AppsWidgetBundle: WidgetBundle {
    var body: some Widget {
        AppGridWidget()
        SingleAppWidget()
    }
}
