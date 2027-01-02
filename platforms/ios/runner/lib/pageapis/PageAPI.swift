import WebKit

/// The native side of an API that Acode adds to pages
@MainActor
protocol PageAPI: AnyObject {
    func handle(_ action: String, _ request: PageRequest)
    /// The page is gone.
    func close()
}

/// What a page asks for. It waits for exactly one reply.
@MainActor
struct PageRequest {
    let params: [String: Any]
    let page: Page
    private let id: Int
    private let send: ([String: Any]) -> Void

    /// Who asks
    struct Page {
        /// Such as `https://example.com`
        let site: String
        /// What the user knows it by
        let name: String
        /// Set if the page belongs to an app that the user made
        let app: PageOwner?
        /// Whether it is a page of Acode itself
        let isAcode: Bool
    }

    init?(_ params: [String: Any], page: Page, send: @escaping ([String: Any]) -> Void) {
        guard let id = params["id"] as? Int else { return nil }
        self.id = id
        self.params = params
        self.page = page
        self.send = send
    }

    func text(_ key: String) -> String { params[key] as? String ?? "" }

    func reply(_ result: Any = true) { send(["id": id, "result": result]) }

    func reject(_ error: PageAPIError) { send(["id": id, "error": ["name": error.name, "message": error.message]]) }

    func settle(_ result: Result<Any, PageAPIError>) {
        switch result {
        case .success(let value): reply(value)
        case .failure(let error): reject(error)
        }
    }

    /// Tells the page something that it doesn't wait for.
    func sendEvent(_ event: [String: Any]) { send(event) }
}

/// An app that the user made
struct PageOwner {
    /// Names what belongs to it, such as its reminders
    let id: String
    /// Opens it
    let link: String
    /// Where Acode serves it, such as `http://127.0.0.1:20001`
    let origin: String
    /// What the user calls it
    let name: String?

    /// Its page can lead to others, even on the same phone, which are on their own again.
    func owns(_ page: WKSecurityOrigin) -> Bool { page.site == origin }
}

/// An error that pages receive as a `DOMException` of this name
struct PageAPIError: Error, Equatable {
    let name: String
    let message: String

    static func notFound(_ message: String) -> Self { .init(name: "NotFoundError", message: message) }
    static func notAllowed(_ message: String) -> Self { .init(name: "NotAllowedError", message: message) }
    static func network(_ message: String) -> Self { .init(name: "NetworkError", message: message) }
}
