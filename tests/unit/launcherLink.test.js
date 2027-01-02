// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	toast: vi.fn(),
	closePages: vi.fn(),
	closeWebApp: vi.fn(),
	isWebAppOpen: vi.fn(),
	closeBrowser: vi.fn(),
	platform: { isIOS: true },
	finishPlugins: () => {},
	finishSlowPlugins: () => {},
	listeners: new Set(),
	launcher: {
		load: vi.fn(),
		get: vi.fn(),
		launch: vi.fn(),
		onChange(listener) {
			mocks.listeners.add(listener);
			return () => mocks.listeners.delete(listener);
		},
	},
	tabsRestored: undefined,
	mayNeedPluginHandler: vi.fn(),
	showError: vi.fn(),
}));

vi.mock("components/toast", () => ({ default: mocks.toast }));
vi.mock("lib/restoredTabs", () => ({
	waitForRestoredTabs: () => mocks.tabsRestored,
}));
vi.mock("utils/closePages", () => ({ default: mocks.closePages }));
vi.mock("lib/appLauncher/webApp", () => ({
	closeWebApp: mocks.closeWebApp,
	isWebAppOpen: mocks.isWebAppOpen,
}));
vi.mock("native/browser", () => ({ default: { close: mocks.closeBrowser } }));
vi.mock("lib/platform", () => ({ default: mocks.platform }));
vi.mock("utils/helpers", () => ({ default: { error: mocks.showError } }));
vi.mock("lib/appLauncher", () => ({
	default: mocks.launcher,
	isUserApp: (app) => "action" in app,
}));
vi.mock("handlers/documentPlugins", () => ({
	mayNeedPluginHandler: mocks.mayNeedPluginHandler,
}));
vi.mock("lib/loadPlugins", () => ({
	waitForInitialPluginLoad: () =>
		new Promise((resolve) => {
			mocks.finishPlugins = resolve;
		}),
	waitForSlowPlugins: () =>
		new Promise((resolve) => {
			mocks.finishSlowPlugins = resolve;
		}),
}));

const { default: openLauncherLink } = await import("handlers/launcherLink");
const app = { id: "github" };

beforeEach(() => {
	vi.resetAllMocks();
	sessionStorage.clear();
	mocks.tabsRestored = undefined;
	mocks.platform.isIOS = true;
	mocks.mayNeedPluginHandler.mockResolvedValue(false);
	vi.stubGlobal("strings", {
		"launcher:not-found": "gone",
		"loading plugins": "loading",
	});
	mocks.launcher.get.mockImplementation((id) =>
		id === app.id ? app : undefined,
	);
});

it("waits for the plugin that adds the app", async () => {
	const opening = openLauncherLink("github", false);
	await settle();
	expect(mocks.launcher.launch).not.toHaveBeenCalled();
	mocks.finishPlugins();
	await opening;
	expect(mocks.launcher.launch).toHaveBeenCalledWith(app);
});

it("says so when the app is gone", async () => {
	const opening = openLauncherLink("removed", false);
	await settle();
	mocks.finishPlugins();
	await settle();
	mocks.finishSlowPlugins();
	await opening;
	expect(mocks.listeners.size).toBe(0);
	expect(mocks.toast).toHaveBeenCalledWith("gone");
	expect(mocks.launcher.launch).not.toHaveBeenCalled();
});

it("opens a repeated launch link once, and a tapped one every time", async () => {
	for (const mayBeRepeated of [true, true, false, false]) {
		const opening = openLauncherLink("github", mayBeRepeated);
		await settle();
		mocks.finishPlugins();
		await opening;
	}
	expect(mocks.launcher.launch).toHaveBeenCalledTimes(3);
});

it("doesn't open a tapped link again after the page reloads", async () => {
	for (const mayBeRepeated of [false, true]) {
		const opening = openLauncherLink("github", mayBeRepeated);
		await settle();
		mocks.finishPlugins();
		await opening;
	}
	expect(mocks.launcher.launch).toHaveBeenCalledOnce();
});

it("closes what would cover the app before it opens", async () => {
	const action = { type: "website", value: "example.com" };
	mocks.launcher.get.mockReturnValue({ id: "mine", action });
	await openLauncherLink("mine", false);
	const [closed] = mocks.closeWebApp.mock.invocationCallOrder;
	const [launched] = mocks.launcher.launch.mock.invocationCallOrder;
	const [browserClosed] = mocks.closeBrowser.mock.invocationCallOrder;
	expect(closed).toBeLessThan(launched);
	expect(browserClosed).toBeLessThan(launched);
});

it("leaves it to Android to close the browser", async () => {
	mocks.platform.isIOS = false;
	const action = { type: "website", value: "example.com" };
	mocks.launcher.get.mockReturnValue({ id: "mine", action });
	await openLauncherLink("mine", false);
	expect(mocks.closeBrowser).not.toHaveBeenCalled();
});

it.each([
	[true, 0],
	[false, 1],
])("leaves the app open that the link is for, on iOS: %s", async (isIOS, launches) => {
	mocks.platform.isIOS = isIOS;
	mocks.isWebAppOpen.mockResolvedValueOnce(true);
	const action = { type: "website", value: "example.com" };
	mocks.launcher.get.mockReturnValue({ id: "mine", action });
	await openLauncherLink("mine", false);
	expect(mocks.closeWebApp).toHaveBeenCalledTimes(launches);
	expect(mocks.launcher.launch).toHaveBeenCalledTimes(launches);
});

it("runs a script after plugins loaded, which it may use", async () => {
	const script = { type: "script", value: "file:///notes.js" };
	mocks.launcher.get.mockReturnValue({ id: "mine", action: script });
	const opening = openLauncherLink("mine", false);
	await settle();
	expect(mocks.launcher.launch).not.toHaveBeenCalled();
	mocks.finishPlugins();
	await opening;
	expect(mocks.launcher.launch).toHaveBeenCalledOnce();
});

it("shows why an app couldn't be opened", async () => {
	const error = new Error("No app can open it");
	mocks.launcher.launch.mockRejectedValueOnce(error);
	const opening = openLauncherLink("github", false);
	await settle();
	mocks.finishPlugins();
	await opening;
	expect(mocks.showError).toHaveBeenCalledWith(error);
});

it("opens an app whose plugin is added after startup stopped waiting", async () => {
	const lateApp = { id: "late" };
	const opening = openLauncherLink("late", false);
	await settle();
	mocks.finishPlugins();
	await settle();
	mocks.launcher.get.mockReturnValue(lateApp);
	for (const listener of mocks.listeners) listener();
	await opening;
	expect(mocks.launcher.launch).toHaveBeenCalledWith(lateApp);
	expect(mocks.toast).not.toHaveBeenCalledWith("gone");
	expect(mocks.listeners.size).toBe(0);
});

it.each([
	["website", false, true],
	["file", false, true],
	["file", true, false],
])("opens the user's %s app before plugins load: %s, %s", async (type, needsHandler, isOpened) => {
	const userApp = { id: "mine", action: { type, value: "value" } };
	mocks.launcher.get.mockReturnValue(userApp);
	mocks.mayNeedPluginHandler.mockResolvedValue(needsHandler);
	const opening = openLauncherLink("mine", false);
	await settle();
	expect(mocks.launcher.launch).toHaveBeenCalledTimes(isOpened ? 1 : 0);
	mocks.finishPlugins();
	await settle();
	mocks.finishSlowPlugins();
	await opening;
	expect(mocks.launcher.launch).toHaveBeenCalledOnce();
});

it("waits for the tabs of the last session, which would cover the app's", async () => {
	let finishRestoring;
	mocks.tabsRestored = new Promise((resolve) => {
		finishRestoring = resolve;
	});
	const action = { type: "file", value: "file:///notes.txt" };
	mocks.launcher.get.mockReturnValue({ id: "mine", action });
	const opening = openLauncherLink("mine", false);
	await settle();
	expect(mocks.launcher.launch).not.toHaveBeenCalled();
	finishRestoring();
	await opening;
	expect(mocks.launcher.launch).toHaveBeenCalledOnce();
});

it.each([
	["website", "example.com"],
	["phoneApp", "com.example.app"],
	["file", "file:///calculator/index.html"],
])("opens a %s at once if it covers the tabs: %s", async (type, value) => {
	mocks.tabsRestored = new Promise(() => {});
	mocks.launcher.get.mockReturnValue({ id: "mine", action: { type, value } });
	await openLauncherLink("mine", false);
	expect(mocks.launcher.launch).toHaveBeenCalledOnce();
});

function settle() {
	return new Promise((resolve) => setTimeout(resolve));
}
