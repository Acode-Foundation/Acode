import WidgetKit
import XCTest
@testable import runner

final class PinnedAppsTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: folder)
    }

    func testAnEditedAppKeepsItsPlaceUntilItIsRemoved() throws {
        let apps = PinnedApps(folder: folder)
        XCTAssertEqual(try apps.load(), [])
        try apps.save(app("blog", title: "Blog"))
        try apps.save(app("calc", title: "Calculator"))
        try apps.save(app("blog", title: "My blog"))
        XCTAssertEqual(try apps.load().map(\.title), ["My blog", "Calculator"])
        XCTAssertFalse(try apps.save(app("blog", title: "My blog")))
        XCTAssertTrue(try apps.save(app("blog", title: "Blog")))
        try apps.remove(id: "blog")
        XCTAssertEqual(try PinnedApps(folder: folder).load(), [app("calc", title: "Calculator")])
    }

    func testReadsAppsSavedBeforeTheyHadAPlugin() throws {
        let saved = #"[{"id":"blog","title":"Blog","link":"acode:\/\/launcher\/open\/blog\/key","icon":"AQ=="}]"#
        try Data(saved.utf8).write(to: folder.appendingPathComponent("pinned-apps.json"))
        XCTAssertEqual(try PinnedApps(folder: folder).load(), [app("blog", title: "Blog")])
    }

    func testAcodeAndItsWidgetShareAFolder() throws {
        XCTAssertNoThrow(try PinnedApps().load())
        let widget = try XCTUnwrap(Bundle.main.builtInPlugInsURL).appendingPathComponent("AppsWidget.appex")
        XCTAssertEqual(Bundle(url: widget)?.bundleIdentifier, "app.acode.widget")
    }

    func testEachWidgetSizeHasRoomForItsApps() {
        let sizes: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge]
        XCTAssertEqual(sizes.map(\.appCount), [1, 8, 16])
    }

    private func app(_ id: String, title: String) -> PinnedApp {
        PinnedApp(id: id, title: title, link: URL(string: "acode://launcher/open/\(id)/key")!, icon: Data([1]))
    }
}
