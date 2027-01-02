import WidgetKit

/// How many apps Acode's widget shows in each of its sizes.
extension WidgetFamily {
    static let appColumns = 4

    var appRows: Int { self == .systemLarge ? 4 : 2 }
    var appCount: Int { self == .systemSmall ? 1 : appRows * Self.appColumns }
}
