import XCTest
@testable import runner

final class SSHSecurityTests: XCTestCase {
    func testProfileEditsKeepCredentialsNativeAndPreserveBlankSecrets() throws {
        let namespace = "ssh-test." + UUID().uuidString
        let store = SSHProfileStore(namespace: namespace)
        defer { try? SecretStore(namespace: namespace + ".profiles").clear() }
        let (id, profile) = try store.save([NSNull(), " host ", 22, " user ", "password", "secret", "", ""], legacy: false)
        XCTAssertTrue(id.hasPrefix("profile-"))
        XCTAssertEqual(profile.hostname, "host")
        XCTAssertEqual(profile.username, "user")
        XCTAssertNil(profile.info(id: id)["password"])
        XCTAssertThrowsError(try store.save([id, "host", 22, "user", "password", "replacement"], legacy: true))
        let (editedID, edited) = try store.save([id, "other", 2200, "new", "password", ""], legacy: false)
        XCTAssertEqual(editedID, id)
        XCTAssertEqual(edited.password, "secret")
        XCTAssertEqual(try SSHProfileStore(namespace: namespace).profile(id).hostname, "other")
        XCTAssertThrowsError(try store.save([id, "host", 0, "user", "password", "changed"], legacy: false))
        XCTAssertEqual(try store.profile(id).password, "secret")
        let key = AppFiles.shared.cache.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: key) }
        try Data("private fixture key".utf8).write(to: key)
        let converted = try store.save([id, "host", 22, "user", "key", "", key.absoluteString, "passphrase"], legacy: false).1
        XCTAssertEqual(converted.password, "")
        XCTAssertNil(converted.info(id: id)["privateKey"])
        let preserved = try store.save([id, "host", 22, "user", "key", "", "", ""], legacy: false).1
        XCTAssertEqual(preserved.privateKey, converted.privateKey)
        XCTAssertEqual(preserved.passphrase, "passphrase")
        let corrected = try store.save([id, "host", 22, "user", "key", "", "", "corrected"], legacy: false).1
        XCTAssertEqual(corrected.privateKey, converted.privateKey)
        XCTAssertEqual(corrected.passphrase, "corrected")
        try store.remove(id)
        XCTAssertThrowsError(try store.profile(id))
    }

    func testProfilesAreFoundByTheLowercaseIDOfTheirURL() throws {
        let namespace = "ssh-test." + UUID().uuidString
        let store = SSHProfileStore(namespace: namespace)
        let profiles = SecretStore(namespace: namespace + ".profiles")
        defer { try? profiles.clear() }
        let id = try store.save([NSNull(), "host", 22, "user", "password", "secret"], legacy: false).0
        XCTAssertEqual(id, id.lowercased())
        XCTAssertEqual(try store.profile(id).password, "secret")
        let older = "profile-" + UUID().uuidString
        try profiles.set(older, value: String(decoding: JSONEncoder().encode(store.profile(id)), as: UTF8.self))
        XCTAssertEqual(try store.profile(older.lowercased()).password, "secret")
        try store.remove(older.lowercased())
        XCTAssertFalse(try profiles.keys().contains(older))
    }

    func testChangedHostKeysNeedExplicitConfirmation() throws {
        let namespace = "ssh-test." + UUID().uuidString
        let store = SSHProfileStore(namespace: namespace)
        defer { try? SecretStore(namespace: namespace + ".knownHosts").clear() }
        let key = Data("first key".utf8)
        XCTAssertThrowsError(try store.verify(endpoint: "host:22", key: key, algorithm: "ssh-rsa", confirm: { _ in false })) { error in
            XCTAssertEqual((error as? SSHFailure)?.payload["code"] as? String, "HOST_KEY_REJECTED")
        }
        try store.verify(endpoint: "host:22", key: key, algorithm: "ssh-rsa") { fingerprint in
            XCTAssertTrue(fingerprint.hasPrefix("SHA256:")); return true
        }
        try SSHProfileStore(namespace: namespace).verify(endpoint: "host:22", key: key, algorithm: "ssh-rsa") { _ in XCTFail("Known key prompted again"); return false }
        XCTAssertThrowsError(try store.verify(endpoint: "host:22", key: Data("changed".utf8), algorithm: "ssh-rsa", confirm: { _ in XCTFail("Changed key offered trust"); return true })) { error in
            let failure = error as? SSHFailure
            XCTAssertEqual(failure?.payload["code"] as? String, "HOST_KEY_CHANGED")
            XCTAssertNotNil(failure?.payload["expectedFingerprint"])
            XCTAssertEqual(failure?.payload["nonRetryable"] as? Bool, true)
        }
        let changed = Data("changed".utf8)
        try store.verify(endpoint: "host:22", key: changed, algorithm: "ssh-rsa", confirmChange: { saved, received in
            XCTAssertNotEqual(saved, received); return true
        }) { _ in XCTFail("Changed key was treated as an unknown host"); return false }
        try store.verify(endpoint: "host:22", key: changed, algorithm: "ssh-rsa") { _ in XCTFail("Replaced key prompted again"); return false }
    }

    func testDeletingTheLastProfileForgetsItsHostKey() throws {
        let namespace = "ssh-test." + UUID().uuidString
        let store = SSHProfileStore(namespace: namespace)
        let hosts = SecretStore(namespace: namespace + ".knownHosts")
        defer { try? SecretStore(namespace: namespace + ".profiles").clear(); try? hosts.clear() }
        let first = try store.save([NSNull(), "host", 22, "first", "password", "secret"], legacy: false).0
        let second = try store.save([NSNull(), "host", 22, "second", "password", "secret"], legacy: false).0
        try store.verify(endpoint: "host:22", key: Data("key".utf8), algorithm: "ssh-rsa") { _ in true }
        try store.remove(first)
        XCTAssertFalse(try hosts.get("host:22").isEmpty)
        try store.remove(second)
        XCTAssertTrue(try hosts.get("host:22").isEmpty)
    }

    func testUnreadableProfilesKeepTheHostKey() throws {
        let namespace = "ssh-test." + UUID().uuidString
        let store = SSHProfileStore(namespace: namespace)
        let profiles = SecretStore(namespace: namespace + ".profiles")
        let hosts = SecretStore(namespace: namespace + ".knownHosts")
        defer { try? profiles.clear(); try? hosts.clear() }
        let id = try store.save([NSNull(), "host", 22, "user", "password", "secret"], legacy: false).0
        try profiles.set("profile-unreadable", value: "unreadable")
        try store.verify(endpoint: "host:22", key: Data("key".utf8), algorithm: "ssh-rsa") { _ in true }
        try store.remove(id)
        XCTAssertFalse(try hosts.get("host:22").isEmpty)
    }

    func testTerminalUnicodeSurvivesEveryByteBoundary() {
        let value = "Acode ✓ 日本語 🦊\r\n"
        let bytes = Data(value.utf8)
        for boundary in 0...bytes.count {
            var decoder = SSHTextDecoder()
            let text = decoder.append(Data(bytes.prefix(boundary))) + decoder.append(Data(bytes.dropFirst(boundary))) + decoder.finish()
            XCTAssertEqual(text, value)
        }
        var decoder = SSHTextDecoder()
        XCTAssertEqual(bytes.map { decoder.append(Data([$0])) }.joined() + decoder.finish(), value)
    }
}
