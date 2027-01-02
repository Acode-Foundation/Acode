import NetworkExtension

/// Joins the Wi-Fi network of a nearby device while a page uses it. iOS asks the user, and
/// leaves the network by itself once Acode is in the background for a while.
@MainActor
final class WifiAPI: PageAPI {
    private let manager = NEHotspotConfigurationManager.shared
    private var joinedName: String?

    func handle(_ action: String, _ request: PageRequest) {
        close()
        guard action == "connect" else { request.reply(); return }
        let name = request.text("ssid")
        let password = request.text("password")
        let network = password.isEmpty
            ? NEHotspotConfiguration(ssid: name) : NEHotspotConfiguration(ssid: name, passphrase: password, isWEP: false)
        network.joinOnce = true
        joinedName = name
        Task {
            do {
                try await manager.apply(network)
                finish(name, nil, request)
            } catch {
                finish(name, Self.describe(error), request)
            }
        }
    }

    func close() {
        if let joinedName { manager.removeConfiguration(forSSID: joinedName) }
        joinedName = nil
    }

    private func finish(_ name: String, _ problem: PageAPIError?, _ request: PageRequest) {
        if let problem {
            if joinedName == name { joinedName = nil }
            request.reject(problem)
        } else if joinedName == name {
            request.reply()
        } else {
            manager.removeConfiguration(forSSID: name)
            request.reject(.init(name: "AbortError", message: "The page left the network."))
        }
    }

    static func describe(_ error: Error) -> PageAPIError? {
        let error = error as NSError
        guard error.domain == NEHotspotConfigurationErrorDomain else { return .network(error.localizedDescription) }
        switch NEHotspotConfigurationError(rawValue: error.code) {
        case .alreadyAssociated: return nil
        case .userDenied: return .notAllowed("The user didn't allow joining the network.")
        case .invalidSSID, .invalidWPAPassphrase, .invalidWEPPassphrase:
            return .init(name: "SyntaxError", message: error.localizedDescription)
        default: return .network(error.localizedDescription)
        }
    }
}
