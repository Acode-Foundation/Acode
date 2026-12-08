import XCTest
import WebKit
@testable import runner

@MainActor
final class PreviewTransferTests: BridgeTestCase {
    func testClosingPreviewCancelsUnconfirmedDownload() async throws {
        let server = try HTTPFixture()
        try await server.start()
        defer { server.stop() }
        let browser = try await presentBrowser(server.origin + "/preview-transfers")
        _ = try await browser.webView.evaluateJavaScript("document.querySelector('a').click()")
        for _ in 0..<100 {
            if browser.pendingDialog != nil { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertEqual(browser.activeDialog?.title, "Download file")
        XCTAssertNotNil(browser.pendingDialog)
        XCTAssertTrue(PreviewDownloadManager.shared.transfers.isEmpty)
        await close(browser)
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertNil(browser.pendingDialog)
        XCTAssertNil(browser.activeDialog)
        XCTAssertTrue(PreviewDownloadManager.shared.transfers.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: AppFiles.shared.documents.appendingPathComponent("Downloads/" + server.downloadName).path))
    }

    func testClosingPreviewCancelsQueuedCacheNavigation() async throws {
        let server = try HTTPFixture()
        try await server.start()
        defer { server.stop() }
        let browser = try await presentBrowser(server.origin + "/page")
        browser.auxiliaryPresenter = browser.presentingViewController
        browser.disableCache = true
        var navigated = false
        browser.prepareNavigation { navigated = true }
        await close(browser)
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertFalse(navigated, "Closing a preview must cancel navigation waiting for cache removal")
        browser.prepareNavigation { navigated = true }
        XCTAssertFalse(navigated)
        XCTAssertNil(browser.dialogPresenter)
    }

    func testDisableCacheRefreshesPreviouslyCachedResource() async throws {
        let server = try HTTPFixture()
        try await server.start()
        defer { server.stop() }
        let store = WKWebsiteDataStore(forIdentifier: UUID())
        addTeardownBlock { @MainActor in
            await store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
        }
        let url = server.origin + "/cached-script-page"
        let browser = try await presentBrowser(url, dataStore: store)
        _ = try await browser.webView.evaluateJavaScript("document.cookie='previewSession=keep; path=/'; localStorage.setItem('previewDraft', 'keep')")
        let cached = try await scriptVersion(browser)
        try await finishNavigation(browser) { browser.load(try XCTUnwrap(URL(string: url))) }
        let reused = try await scriptVersion(browser)
        XCTAssertEqual(reused, cached, "Navigating again must reuse the cached script")
        try await finishNavigation(browser) { browser.refresh() }
        let revalidated = try await scriptVersion(browser)
        XCTAssertEqual(revalidated, cached, "A normal refresh must revalidate the cached script")
        // iOS 18 WebKit can keep serving a just-cached response after removeData, so assert the
        // origin reload that bypasses every cache layer rather than eviction timing.
        browser.disableCache = true
        try await finishNavigation(browser) { browser.refresh() }
        let refreshed = try await scriptVersion(browser)
        XCTAssertNotEqual(refreshed, cached, "Cache-disabled refresh must fetch the script from the server")
        let preserved = try await browser.webView.evaluateJavaScript("document.cookie.includes('previewSession=keep') && localStorage.getItem('previewDraft') === 'keep'") as? Bool
        XCTAssertEqual(preserved, true, "Disabling cache must preserve the preview's session and stored data")
        await close(browser)
    }

    private func presentBrowser(_ origin: String, dataStore: WKWebsiteDataStore? = nil) async throws -> PreviewViewController {
        let webView = try await editorWebView()
        var responder: UIResponder? = webView
        while responder != nil, !(responder is WebViewController) { responder = responder?.next }
        let host = try XCTUnwrap(responder as? WebViewController)
        XCTAssertNil(host.presentedViewController)
        let url = try XCTUnwrap(URL(string: origin))
        let browser = PreviewViewController(url: url, theme: [:], console: false, dataStore: dataStore)
        browser.consoleEnabled = false
        var loaded = XCTestExpectation(description: "Initial preview navigation finished")
        loaded.assertForOverFulfill = false
        browser.onPageFinished = { loaded.fulfill() }
        await withCheckedContinuation { continuation in host.present(browser, animated: false) { continuation.resume() } }
        addTeardownBlock { @MainActor in
            if browser.presentingViewController != nil { await self.close(browser) }
        }
        defer { browser.onPageFinished = nil }
        if await XCTWaiter().fulfillment(of: [loaded], timeout: 5) == .completed { return browser }
        // Hosted simulators occasionally stall a new web process's first load, which these
        // tests are not about, so load once more before treating it as a failure.
        let firstFailure = dismissNavigationError(browser)
        loaded = XCTestExpectation(description: "Retried preview navigation finished")
        loaded.assertForOverFulfill = false
        browser.load(url)
        if await XCTWaiter().fulfillment(of: [loaded], timeout: 10) == .completed { return browser }
        let failure = dismissNavigationError(browser) ?? firstFailure ?? "no navigation error reported"
        XCTFail("Preview never finished loading \(origin): \(failure)")
        throw NSError(domain: "PreviewTransferTests", code: 1)
    }

    private func dismissNavigationError(_ browser: PreviewViewController) -> String? {
        let message = browser.activeDialog?.message
        browser.pendingDialog?()
        browser.activeDialog?.dismiss(animated: false)
        return message
    }

    private func finishNavigation(_ browser: PreviewViewController, _ navigate: () throws -> Void) async throws {
        let finished = expectation(description: "Preview navigation finished")
        browser.onPageFinished = { finished.fulfill() }
        defer { browser.onPageFinished = nil }
        try navigate()
        await fulfillment(of: [finished], timeout: 5)
    }

    private func scriptVersion(_ browser: PreviewViewController) async throws -> String {
        let version = try await browser.webView.evaluateJavaScript("window.fixtureScriptVersion") as? String
        return try XCTUnwrap(version)
    }

    private func close(_ browser: PreviewViewController) async {
        let presenter = browser.presentingViewController
        await withCheckedContinuation { continuation in
            browser.onClose = { continuation.resume() }
            browser.close()
        }
        XCTAssertNil(browser.presentingViewController, "Preview must leave the presentation hierarchy after closing")
        XCTAssertNil(presenter?.presentedViewController, "Closing a preview must restore the editor")
    }
}
