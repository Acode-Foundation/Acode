// @vitest-environment happy-dom

import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
	const uiSettings = {};
	const subPage = (name) =>
		vi.fn(() => ({
			name,
			isOpen: false,
			dispose: vi.fn(),
			show: vi.fn(),
			takeValues: vi.fn(),
		}));
	return {
		uiSettings,
		settings: {
			value: { appIcon: "default" },
			uiSettings,
			on: vi.fn(),
			off: vi.fn(),
		},
		editorSettings: subPage("editor"),
		scrollSettings: subPage("scroll"),
		parseJSON: vi.fn(() => null),
		stopTracking: vi.fn(),
		trackPromotionImpressions: vi.fn(),
	};
});

vi.mock("components/settingsPage", () => ({
	default: (_title, items) => {
		const closeCallbacks = [];
		const $items = items.map(({ key }) => ({ dataset: { key } }));
		return {
			show: vi.fn(),
			getListElement: () => ({
				querySelector: () => ({}),
				querySelectorAll: () => $items,
			}),
			onClose: (callback) => closeCallbacks.push(callback),
			close: () => {
				for (const callback of closeCallbacks) callback();
			},
		};
	},
}));
vi.mock("lib/settings", () => ({ default: mocks.settings }));
vi.mock("lib/config", () => ({ default: { HAS_PRO: true } }));
vi.mock("lib/platform", () => ({ default: { isIOS: false } }));
vi.mock("lib/appIcons", () => ({ APP_ICONS: [{ id: "default", image: "" }] }));
vi.mock("utils/helpers", () => ({
	default: {
		parseJSON: mocks.parseJSON,
		shouldAllowExternalPurchase: () => true,
	},
}));
vi.mock("pages/appIconSetting", () => ({
	default: vi.fn(),
	preloadAppIconSetting: vi.fn(),
}));
vi.mock("components/toast", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({ default: {} }));
vi.mock("lib/actionStack", () => ({ default: {} }));
vi.mock("lib/openFile", () => ({ default: vi.fn() }));
vi.mock("lib/privacyChoicesController.mjs", () => ({
	bindPrivacyChoices: vi.fn(),
}));
vi.mock("lib/promotionImpressions", () => ({
	default: mocks.trackPromotionImpressions,
}));
vi.mock("lib/removeAds", () => ({
	requestProPurchase: vi.fn(),
	restorePurchases: vi.fn(),
}));
vi.mock("lib/startAd", () => ({
	showPrivacyOptions: vi.fn(),
	subscribePrivacyState: vi.fn(),
}));
vi.mock("pages/about", () => ({ default: vi.fn() }));
vi.mock("pages/changelog/changelog", () => ({ default: vi.fn() }));
vi.mock("pages/plugins", () => ({ default: vi.fn() }));
vi.mock("pages/sponsors", () => ({ default: vi.fn() }));
vi.mock("pages/themeSetting", () => ({ default: vi.fn() }));
vi.mock("settings/appSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/backupRestore", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/editorSettings", () => ({ default: mocks.editorSettings }));
vi.mock("settings/filesSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/formatterSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/lspSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/previewSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/scrollSettings", () => ({ default: mocks.scrollSettings }));
vi.mock("settings/searchSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/syncSettings", () => ({ default: vi.fn(() => ({})) }));
vi.mock("settings/terminalSettings", () => ({ default: vi.fn(() => ({})) }));

import mainSettings from "settings/mainSettings";

const pageKeys = ["main-settings", "editor-settings", "scroll-settings"];

beforeEach(() => {
	globalThis.strings = new Proxy({}, { get: (_, key) => String(key) });
	globalThis.BuildInfo = { version: "test" };
	String.prototype.capitalize ??= function capitalize() {
		return this;
	};
	for (const key of Object.getOwnPropertyNames(mocks.uiSettings)) {
		delete mocks.uiSettings[key];
	}
	vi.clearAllMocks();
});

it("disposes sub-pages and removes the session's entries when Settings closes", () => {
	mainSettings();
	const main = mocks.uiSettings["main-settings"];
	const editor = mocks.uiSettings["editor-settings"];
	const scroll = mocks.uiSettings["scroll-settings"];

	main.close();

	expect(editor.dispose).toHaveBeenCalledOnce();
	expect(scroll.dispose).toHaveBeenCalledOnce();
	for (const key of pageKeys) {
		expect(Object.getOwnPropertyNames(mocks.uiSettings)).not.toContain(key);
	}
});

it("gives a Settings page opened beneath back its own entries", () => {
	mainSettings();
	const outerMain = mocks.uiSettings["main-settings"];
	const outerEditor = mocks.uiSettings["editor-settings"];
	mainSettings();
	const innerMain = mocks.uiSettings["main-settings"];
	const innerEditor = mocks.uiSettings["editor-settings"];
	expect(innerEditor).not.toBe(outerEditor);

	innerMain.close();

	expect(innerEditor.dispose).toHaveBeenCalledOnce();
	expect(outerEditor.dispose).not.toHaveBeenCalled();
	expect(mocks.uiSettings["main-settings"]).toBe(outerMain);
	expect(mocks.uiSettings["editor-settings"]).toBe(outerEditor);
	const outerScroll = mocks.uiSettings["scroll-settings"];
	expect(mocks.scrollSettings).toHaveBeenCalledOnce();

	outerMain.close();

	expect(outerEditor.dispose).toHaveBeenCalledOnce();
	expect(outerScroll.dispose).toHaveBeenCalledOnce();
	for (const key of pageKeys) {
		expect(Object.getOwnPropertyNames(mocks.uiSettings)).not.toContain(key);
	}
});

it("brings sub-pages up to date when settings change outside of them", () => {
	mainSettings();
	const editor = mocks.uiSettings["editor-settings"];
	const scroll = mocks.uiSettings["scroll-settings"];
	const sync = mocks.uiSettings["sync-settings"];
	const lsp = mocks.uiSettings["lsp-settings"];
	scroll.isOpen = true;
	delete lsp.takeValues;

	const [, refresh] = mocks.settings.on.mock.calls.find(
		([event]) => event === "reload",
	);
	refresh();

	expect(editor.dispose).toHaveBeenCalledOnce();
	expect(mocks.uiSettings["editor-settings"]).not.toBe(editor);

	const [newerPage] = scroll.takeValues.mock.calls[0];
	expect(newerPage).not.toBe(scroll);
	expect(newerPage.dispose).toHaveBeenCalledOnce();
	expect(mocks.uiSettings["scroll-settings"]).toBe(scroll);
	expect(scroll.dispose).not.toHaveBeenCalled();

	expect(mocks.uiSettings["sync-settings"]).toBe(sync);
	expect(mocks.uiSettings["lsp-settings"]).toBe(lsp);

	mocks.uiSettings["main-settings"].close();
	expect(mocks.settings.off).toHaveBeenCalledWith("reload", refresh);
	for (const key of pageKeys) {
		expect(Object.getOwnPropertyNames(mocks.uiSettings)).not.toContain(key);
	}
});

it("tracks promotions that have an id until Settings closes", () => {
	mocks.trackPromotionImpressions.mockReturnValue(mocks.stopTracking);
	mocks.parseJSON.mockReturnValueOnce([
		{ id: "first", url: "https://go.acode.app/p/first", label: "First" },
		{ url: "https://example.com", label: "Cached without an id" },
	]);

	mainSettings();

	const [promotionIds] = mocks.trackPromotionImpressions.mock.calls[0];
	expect(
		[...promotionIds].map(([$item, id]) => [$item.dataset.key, id]),
	).toEqual([["promo-https%3A%2F%2Fgo.acode.app%2Fp%2Ffirst", "first"]]);
	expect(mocks.stopTracking).not.toHaveBeenCalled();
	mocks.uiSettings["main-settings"].close();
	expect(mocks.stopTracking).toHaveBeenCalledOnce();
});
