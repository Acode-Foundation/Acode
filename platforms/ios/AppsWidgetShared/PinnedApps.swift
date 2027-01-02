import Foundation

/// An app of the app drawer that the user put on the home screen.
struct PinnedApp: Codable, Equatable, Identifiable, Sendable {
    let id: String
    let title: String
    let link: URL
    let icon: Data
    /// The plugin that the app is from, if it isn't the user's own.
    var pluginId: String?
}

/// The apps in the widget. Acode writes them to a folder that the widget can read too.
struct PinnedApps {
    private let file: URL?

    init(folder: URL? = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.acode")) {
        file = folder?.appendingPathComponent("pinned-apps.json")
    }

    func load() throws -> [PinnedApp] {
        let file = try location()
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        return try JSONDecoder().decode([PinnedApp].self, from: Data(contentsOf: file))
    }

    /// Keeps the place of an app that is already there, and tells whether anything changed.
    @discardableResult
    func save(_ app: PinnedApp) throws -> Bool {
        var apps = try load()
        if apps.contains(app) { return false }
        if let index = apps.firstIndex(where: { $0.id == app.id }) {
            apps[index] = app
        } else {
            apps.append(app)
        }
        try write(apps)
        return true
    }

    func remove(id: String) throws {
        try write(load().filter { $0.id != id })
    }

    private func write(_ apps: [PinnedApp]) throws {
        try JSONEncoder().encode(apps).write(to: location(), options: .atomic)
    }

    private func location() throws -> URL {
        guard let file else { throw CocoaError(.fileNoSuchFile) }
        return file
    }
}
