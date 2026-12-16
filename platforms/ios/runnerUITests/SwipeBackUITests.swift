import XCTest

@MainActor
final class SwipeBackUITests: XCTestCase {
    func testSwipingOverConsoleContentCancelsOrDismisses() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-acode-ui-testing"]
        app.launch()
        let header = app.webViews.otherElements["banner"].firstMatch
        XCTAssertTrue(header.waitForExistence(timeout: 20))
        // WebKit reports the banner as hittable while the startup splash still covers it.
        let splash = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'App: v'")).firstMatch
        XCTAssertTrue(splash.waitForNonExistence(timeout: 20), "Startup splash still covers the menu")
        header.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        let console = app.webViews.staticTexts["Console"].firstMatch
        XCTAssertTrue(console.waitForExistence(timeout: 5))
        XCTAssertFalse(app.webViews.staticTexts["Exit"].firstMatch.exists)
        console.tap()

        let close = app.buttons["Close preview"]
        XCTAssertTrue(close.waitForExistence(timeout: 10))
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        func swipe(to fraction: CGFloat) {
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: fraction, dy: 0.5))
            edge.press(forDuration: 0.05, thenDragTo: end, withVelocity: 650, thenHoldForDuration: 0.5)
        }
        swipe(to: 0.2)
        XCTAssertTrue(close.exists)
        swipe(to: 0.8)
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
    }
}
