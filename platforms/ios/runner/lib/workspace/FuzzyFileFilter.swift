import Foundation

/// SQL for the indexed files whose name or path has the characters of every word
/// in order. The page ranks them, so the order only keeps likely matches on the
/// first page.
struct FuzzyFileFilter {
    let condition: String
    let order: String
    /// Values of the condition, then of the order
    let values: [String]

    init(_ text: String) {
        let words = text.split(whereSeparator: \.isWhitespace).map(String.init)
        let name = "name LIKE ? ESCAPE '\\'"
        let path = "path LIKE ? ESCAPE '\\'"
        let rank = "CASE WHEN \(name) THEN 0 WHEN \(name) THEN 1 WHEN \(path) THEN 2 WHEN \(name) THEN 3 ELSE 4 END"
        condition = words.map { _ in "(\(name) OR \(path))" }.joined(separator: " AND ")
        order = words.map { _ in rank }.joined(separator: " + ") + ", LENGTH(name), LENGTH(path), name COLLATE NOCASE, path COLLATE NOCASE"
        values = words.flatMap { [Self.spread($0), Self.spread($0)] } + words.flatMap { word in
            let escaped = WorkspaceDatabase.escapeLike(word)
            return [escaped + "%", "%" + escaped + "%", "%" + escaped + "%", Self.spread(word)]
        }
    }

    private static func spread(_ word: String) -> String {
        "%" + word.map { WorkspaceDatabase.escapeLike(String($0)) }.joined(separator: "%") + "%"
    }
}
