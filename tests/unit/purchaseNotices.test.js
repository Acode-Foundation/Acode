import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	config: { HAS_PRO: false },
	disable: vi.fn(async () => {}),
	loaded: vi.fn(async () => {}),
	enablePro: vi.fn(),
	announce: undefined,
}));
vi.mock("lib/config", () => ({ default: mocks.config }));
vi.mock("lib/loadPlugins", () => ({
	updatePluginDisabled: mocks.disable,
	waitForInitialPluginLoad: mocks.loaded,
}));
vi.mock("lib/removeAds", () => ({
	enablePro: mocks.enablePro,
	PRO_PRODUCT_ID: "acode_pro_new",
}));
vi.mock("lib/purchaseWatch", () => ({
	default: vi.fn(),
	onPurchaseChange: (listener) => {
		mocks.announce = listener;
	},
}));

import startPurchaseNotices from "lib/purchaseNotices";
import strings from "../../src/lang/en-us.json";

const plugin = { productId: "sku", name: "Cash $& more", pluginId: "plugin" };
const pro = { productId: "acode_pro_new", name: "Acode Pro" };

beforeEach(() => {
	vi.clearAllMocks();
	mocks.config.HAS_PRO = false;
	vi.stubGlobal("strings", strings);
	vi.stubGlobal("acode", { pushNotification: vi.fn(), unmountPlugin: vi.fn() });
	startPurchaseNotices();
});

it("tells the user that a payment failed, and leaves the plugin alone", () => {
	mocks.announce(plugin, "failed");
	expect(acode.pushNotification).toHaveBeenCalledExactlyOnceWith(
		strings["payment failed"],
		expect.stringContaining("Cash $& more"),
		{ icon: "error", type: "error" },
	);
	expect(mocks.disable).not.toHaveBeenCalled();
});

it("turns a refunded plugin off, once all plugins are loaded", async () => {
	let loaded;
	mocks.loaded.mockReturnValue(
		new Promise((resolve) => {
			loaded = resolve;
		}),
	);
	mocks.announce(plugin, "refunded");
	expect(acode.pushNotification.mock.calls[0][0]).toBe(
		strings["purchase ended"],
	);
	await vi.waitFor(() => expect(mocks.loaded).toHaveBeenCalled());
	expect(mocks.disable).toHaveBeenCalledExactlyOnceWith("plugin", true);
	expect(acode.unmountPlugin).not.toHaveBeenCalled();
	loaded();
	await vi.waitFor(() =>
		expect(acode.unmountPlugin).toHaveBeenCalledExactlyOnceWith("plugin"),
	);
});

it("only tells the user about a refund of Pro, which the next start turns off", () => {
	mocks.announce(pro, "refunded");
	expect(acode.pushNotification).toHaveBeenCalledOnce();
	expect(mocks.disable).not.toHaveBeenCalled();
});

it("turns on Pro once its payment clears", () => {
	mocks.announce(plugin, "purchased");
	expect(mocks.enablePro).not.toHaveBeenCalled();
	mocks.announce(pro, "purchased");
	expect(mocks.enablePro).toHaveBeenCalledOnce();
	mocks.config.HAS_PRO = true;
	mocks.announce(pro, "purchased");
	expect(mocks.enablePro).toHaveBeenCalledOnce();
	expect(acode.pushNotification).not.toHaveBeenCalled();
});
