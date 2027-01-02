import AppIntents

struct ChooseAppIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose App"

    @Parameter(title: "App")
    var app: PinnedAppEntity?
}

struct PinnedAppEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "App"
    static let defaultQuery = PinnedAppQuery()

    let id: String
    let title: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
}

struct PinnedAppQuery: EntityQuery {
    func entities(for ids: [String]) async throws -> [PinnedAppEntity] {
        suggestions.filter { ids.contains($0.id) }
    }

    func suggestedEntities() async throws -> [PinnedAppEntity] { suggestions }

    private var suggestions: [PinnedAppEntity] {
        readPinnedApps().map { PinnedAppEntity(id: $0.id, title: $0.title) }
    }
}
