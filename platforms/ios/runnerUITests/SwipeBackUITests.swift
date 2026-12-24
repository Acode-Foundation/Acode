import XCTest

@MainActor
final class SwipeBackUITests: XCTestCase {
    private let uiTimeout: TimeInterval = 60

    func testSwipingOverConsoleContentCancelsOrDismisses() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US", "-acode-ui-testing"]
        app.launch()
        let header = app.webViews.otherElements["banner"].firstMatch
        XCTAssertTrue(header.waitForExistence(timeout: uiTimeout))
        // WebKit reports the banner as hittable while the startup splash still covers it.
        let splash = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'App: v'")).firstMatch
        XCTAssertTrue(splash.waitForNonExistence(timeout: uiTimeout), "Startup splash still covers the menu")
        header.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        let console = app.webViews.staticTexts["Console"].firstMatch
        XCTAssertTrue(console.waitForExistence(timeout: uiTimeout))
        XCTAssertFalse(app.webViews.staticTexts["Exit"].firstMatch.exists)
        console.tap()

        let close = app.buttons["Close preview"]
        XCTAssertTrue(close.waitForExistence(timeout: uiTimeout))
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        func swipe(to fraction: CGFloat, velocity: XCUIGestureVelocity) {
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: fraction, dy: 0.5))
            edge.press(forDuration: 0.05, thenDragTo: end, withVelocity: velocity, thenHoldForDuration: 0.5)
        }
        // Stay below the closing velocity so that only the distance decides.
        swipe(to: 0.2, velocity: 200)
        XCTAssertTrue(close.exists)
        swipe(to: 0.8, velocity: 650)
        XCTAssertTrue(close.waitForNonExistence(timeout: uiTimeout))
    }
}
