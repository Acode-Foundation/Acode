import CoreBluetooth
import NetworkExtension
import UserNotifications
import WebKit
import XCTest
@testable import runner

@MainActor
final class PageAPITests: XCTestCase {
    func testPagesHaveTheAPIsUnlessNobodyCouldAnswer() async throws {
        let fixture = try HTTPFixture()
        try await fixture.start()
        defer { fixture.stop() }
        let check = "return [typeof Notification, typeof navigator.reminders, typeof navigator.wifi, typeof navigator.bluetooth].join()"
        for hasPageAPIs in [true, false] {
            let browser = PreviewViewController(url: try XCTUnwrap(URL(string: fixture.origin + "/preview-transfers")), theme: [:], console: true, ephemeral: true)
            browser.consoleEnabled = false
            browser.hasPageAPIs = hasPageAPIs
            let loaded = expectation(description: "loaded")
            loaded.assertForOverFulfill = false
            browser.onPageFinished = { loaded.fulfill() }
            browser.loadViewIfNeeded()
            await fulfillment(of: [loaded], timeout: 20)
            let types = try await browser.webView.callAsyncJavaScript(check, arguments: [:], in: nil, contentWorld: .page) as? String
            XCTAssertEqual(types == "function,object,object,object", hasPageAPIs, types ?? "")
            guard hasPageAPIs else { continue }
            // Needs no permission, and travels to the native side and back
            let reminders = try await browser.webView.callAsyncJavaScript(
                "return (await navigator.reminders.getAll()).length", arguments: [:], in: nil, contentWorld: .page) as? Int
            XCTAssertEqual(reminders, 0)
            browser.close()
        }
    }

    func testAQuestionThatCantBeShownIsNotAnswered() async {
        let questions = PageQuestions { nil }
        let question = PageQuestions.Question(site: "https://example.com", text: "Allow example.com?")
        let answer = await questions.ask(question)
        XCTAssertNil(answer)
        XCTAssertNil(questions.answer(to: question))
    }

    func testNotificationsOpenOnlyTheAppThatTheyBelongTo() {
        let content = UNMutableNotificationContent()
        XCTAssertNil(Reminders.link(of: content))
        content.userInfo = ["link": "acode://launcher/open/notes/key"]
        XCTAssertEqual(Reminders.link(of: content)?.absoluteString, "acode://launcher/open/notes/key")
        XCTAssertNotEqual(Reminders.identifier("notes", "1"), Reminders.identifier("timer", "1"))
    }

    func testAPageCanShowMoreNotificationsOnlyAfterAWhile() {
        var limit = NotificationLimit()
        let start = Date.now
        for _ in 0 ..< NotificationLimit.maxCount { XCTAssertTrue(limit.count(at: start)) }
        XCTAssertFalse(limit.count(at: start))
        XCTAssertTrue(limit.count(at: start + NotificationLimit.period))
    }

    func testAnAppOwnsOnlyThePagesOfItsServer() async throws {
        let owner = PageOwner(id: "notes", link: "acode://launcher/open/notes/key", origin: "http://127.0.0.1:20001", name: "Notes")
        for (page, isOwned) in [("http://127.0.0.1:20001/", true), ("http://127.0.0.1:8080/", false), ("http://127.0.0.1/", false)] {
            let webView = WKWebView()
            let origins = OriginHandler()
            webView.configuration.userContentController.add(origins, name: "origin")
            webView.loadHTMLString("<script>webkit.messageHandlers.origin.postMessage(1)</script>", baseURL: URL(string: page))
            try await waitUntil { origins.last != nil }
            XCTAssertEqual(owner.owns(try XCTUnwrap(origins.last)), isOwned, page)
        }
    }

    func testStandardBluetoothIDsAreComplete() {
        XCTAssertEqual(CBUUID(string: "180D").fullString, "0000180d-0000-1000-8000-00805f9b34fb")
        XCTAssertEqual(CBUUID(string: "12345678").fullString, "12345678-0000-1000-8000-00805f9b34fb")
        XCTAssertEqual(
            CBUUID(string: "6E400001-B5A3-F393-E0A9-E50E24DCCA9E").fullString, "6e400001-b5a3-f393-e0a9-e50e24dcca9e")
    }

    func testQuestionsWaitForEachOther() async throws {
        let window = UIWindow(windowScene: try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene))
        let presenter = UIViewController()
        window.rootViewController = presenter
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        let questions = PageQuestions { presenter }
        let ask = { (text: String) in Task { await questions.ask(.init(site: "https://example.com", text: text)) } }
        let first = ask("Camera?")
        let second = ask("Location?")
        let shown = { (text: String) in (presenter.presentedViewController as? UIAlertController)?.message == text }
        try await waitUntil { shown("Camera?") }
        presenter.dismiss(animated: true)
        try await waitUntil { shown("Location?") }
        questions.cancel()
        let answers = await [first.value, second.value]
        XCTAssertEqual(answers, [nil, nil])
    }

    func testABluetoothFilterWithoutAFullUUIDIsRefused() {
        for service in ["", "180D", "heart_rate", "0000180d-0000-1000-8000"] {
            XCTAssertNil(BluetoothFilter(["services": [service]]), service)
        }
    }

    func testABluetoothFilterNeedsEverythingItNames() throws {
        let filter = try XCTUnwrap(BluetoothFilter(["services": ["0000180d-0000-1000-8000-00805f9b34fb"], "namePrefix": "Heart"]))
        let heartRate = CBUUID(string: "180D")
        XCTAssertTrue(filter.matches(name: "Heart 1", services: [heartRate]))
        XCTAssertFalse(filter.matches(name: "Heart 1", services: []))
        XCTAssertFalse(filter.matches(name: nil, services: [heartRate]))
    }

    private func waitUntil(_ isDone: () -> Bool) async throws {
        for _ in 0 ..< 200 where !isDone() { try await Task.sleep(for: .milliseconds(25)) }
        XCTAssertTrue(isDone())
    }

    func testWifiErrorsTellWhoRefused() {
        let describe = { (error: NEHotspotConfigurationError) in
            WifiAPI.describe(NSError(domain: NEHotspotConfigurationErrorDomain, code: error.rawValue))?.name
        }
        XCTAssertNil(describe(.alreadyAssociated))
        XCTAssertEqual(describe(.userDenied), "NotAllowedError")
        XCTAssertEqual(describe(.invalidWPAPassphrase), "SyntaxError")
        XCTAssertEqual(describe(.internal), "NetworkError")
    }
}

private final class OriginHandler: NSObject, WKScriptMessageHandler {
    private(set) var last: WKSecurityOrigin?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        last = message.frameInfo.securityOrigin
    }
}
