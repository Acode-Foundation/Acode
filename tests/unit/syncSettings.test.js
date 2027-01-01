import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	listeners: new Set(),
	status: { state: "off", skipped: [] },
	page: null,
	elements: null,
	callback: null,
	enable: vi.fn(async () => true),
	getLoggedInUser: vi.fn(),
	openProPage: vi.fn(),
	allowsExternalPurchase: true,
}));

vi.mock("components/settingsPage", () => ({
	default: (_title, _items, callback) => {
		mocks.callback = callback;
		return mocks.page;
	},
}));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({
	default: { showTitleLoader: vi.fn(), removeTitleLoader: vi.fn() },
}));
vi.mock("dialogs/select", () => ({ default: vi.fn() }));
vi.mock("lib/auth", () => ({
	default: { getLoggedInUser: mocks.getLoggedInUser },
}));
vi.mock("pages/pro", () => ({ default: mocks.openProPage }));
vi.mock("utils/helpers", () => ({
	default: { shouldAllowExternalPurchase: () => mocks.allowsExternalPurchase },
}));
vi.mock("lib/settingsSync/accountErrors", () => ({ getErrorMessage: vi.fn() }));
vi.mock("lib/settingsSync", () => ({
	default: {
		enable: mocks.enable,
		get status() {
			return mocks.status;
		},
		onChange(listener) {
			mocks.listeners.add(listener);
			return () => mocks.listeners.delete(listener);
		},
	},
}));

import syncSettings from "settings/syncSettings";

let close;

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal(
		"strings",
		new Proxy({}, { get: (_target, name) => String(name) }),
	);
	mocks.elements = { checkbox: {}, status: {} };
	mocks.page = {
		show: vi.fn(),
		setItemDisabled: vi.fn(),
		getListElement: () => ({
			get: (selector) =>
				selector.includes("enabled")
					? mocks.elements.checkbox
					: mocks.elements.status,
		}),
		onClose(callback) {
			close = callback;
		},
	};
});

it("follows the sync each time the page is opened", () => {
	const page = syncSettings();
	for (const [state, text] of [
		["syncing", "sync in progress"],
		["off", "sync off"],
	]) {
		page.show();
		expect(mocks.listeners.size).toBe(1);
		mocks.status = { state, skipped: [] };
		for (const listener of mocks.listeners) listener();
		expect(mocks.elements.status.textContent).toBe(text);
		expect(mocks.elements.checkbox.checked).toBe(state !== "off");

		close();
		expect(mocks.listeners.size).toBe(0);
	}
});

it("shows what changed while the page was closed", () => {
	const page = syncSettings();
	mocks.status = { state: "waiting", skipped: [] };
	page.show();
	expect(mocks.elements.status.textContent).toBe("sync waiting");
});

it.each([
	["turns on with Pro on the account", 1, true, false, 0, 1],
	["turns on once Pro is bought", 0, true, true, 1, 1],
	["stays off when Pro isn't bought", 0, true, false, 1, 0],
	[
		"leaves the reason to the server where Pro is bought in a store",
		0,
		false,
		false,
		0,
		1,
	],
])("%s", async (_name, acode_pro, external, bought, offers, enables) => {
	mocks.getLoggedInUser.mockResolvedValue({ id: 7, acode_pro });
	mocks.allowsExternalPurchase = external;
	mocks.openProPage.mockResolvedValue(bought);
	syncSettings();
	await mocks.callback("enabled", true);

	expect(mocks.openProPage).toHaveBeenCalledTimes(offers);
	expect(mocks.enable).toHaveBeenCalledTimes(enables);
});
