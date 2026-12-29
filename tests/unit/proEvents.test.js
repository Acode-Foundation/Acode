// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const DAY = 24 * 60 * 60 * 1000;
const mocks = vi.hoisted(() => ({
	external: false,
	user: {},
	platform: { isIOS: false },
}));
vi.mock("lib/purchaseWatch", () => ({ watchPurchase: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({
	default: { create: vi.fn(), destroy: vi.fn() },
}));
vi.mock("utils/helpers", () => ({
	default: {
		error: vi.fn(),
		shouldAllowExternalPurchase: () => mocks.external,
		promisify: (fn, ...args) =>
			new Promise((resolve, reject) => fn(...args, resolve, reject)),
	},
}));
vi.mock("lib/auth", () => ({
	default: { getLoggedInUser: async () => mocks.user },
}));
vi.mock("lib/platform", () => ({ default: mocks.platform }));
vi.mock("lib/config", () => ({
	default: { HAS_PRO: false, API_BASE: "https://example.test/api" },
}));
vi.mock("lib/linkPurchases", () => ({ default: vi.fn() }));
vi.mock("lib/customTab", () => ({ default: vi.fn(async () => {}) }));
vi.mock("lib/startAd", () => ({
	BANNER_SUPPRESSION_REASON: {},
	setBannerSuppressed: vi.fn(),
}));

const { default: proEvents } = await import("lib/proEvents");
const { default: config } = await import("lib/config");
const { enablePro, requestProPurchase, restorePurchases } = await import(
	"lib/removeAds"
);
const owned = {
	productIds: ["acode_pro_new"],
	purchaseState: 1,
	isAcknowledged: true,
};
let store;

beforeEach(() => {
	vi.useFakeTimers({ now: Date.UTC(2026, 11, 25), toFake: ["Date"] });
	localStorage.clear();
	config.HAS_PRO = false;
	mocks.external = false;
	mocks.user = { acode_pro: false };
	vi.stubGlobal("strings", {
		"purchase pending": "Pending",
		failed: "Failed",
	});
	vi.stubGlobal("BuildInfo", { debug: false });
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({ ok: true })),
	);
	store = {};
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		PURCHASE_STATE_PENDING: 2,
		ITEM_ALREADY_OWNED: 7,
		USER_CANCELED: 1,
		getProducts: (ids, success) => success([{ productId: ids[0] }]),
		setPurchaseUpdatedListener: (update, error) => {
			store = { update, error };
		},
		getPurchases: (success) => success([]),
		purchase: vi.fn(),
		restorePurchases: (success) => success([owned]),
	});
});

describe("store purchases", () => {
	it("counts one view, one tap however often it is pressed, and the sale", async () => {
		proEvents.recordView("ad");
		const cancelled = requestProPurchase();
		await storeOpened();
		store.error(iap.USER_CANCELED);
		await cancelled;
		const bought = requestProPurchase();
		await storeOpened();
		store.update([owned]);
		await bought;
		enablePro();
		expect(sent()).toEqual(["view ad", "tap ad", "purchase ad"]);
	});

	it("credits the place that first showed the page, for a week", async () => {
		proEvents.recordView("ad");
		vi.setSystemTime(Date.now() + 6 * DAY);
		proEvents.recordView("settings");
		proEvents.recordTap();
		vi.setSystemTime(Date.now() + 2 * DAY);
		proEvents.recordView("settings");
		proEvents.recordTap();
		expect(sent()).toEqual([
			"view ad",
			"view settings",
			"tap ad",
			"view settings",
			"tap settings",
		]);
	});

	it("counts a pending payment once a later launch confirms it", async () => {
		proEvents.recordView("theme");
		const pending = requestProPurchase();
		await storeOpened();
		store.update([{ ...owned, purchaseState: 2 }]);
		await expect(pending).rejects.toBe("Pending");
		expect(sent()).toEqual(["view theme", "tap theme"]);
		enablePro();
		expect(sent().at(-1)).toBe("purchase theme");
	});

	it("counts a payment started late in the week and confirmed after it", async () => {
		proEvents.recordView("theme");
		vi.setSystemTime(Date.now() + 6 * DAY);
		const pending = requestProPurchase();
		await storeOpened();
		store.update([{ ...owned, purchaseState: 2 }]);
		await expect(pending).rejects.toBe("Pending");
		vi.setSystemTime(Date.now() + 2 * DAY);
		enablePro();
		expect(sent().at(-1)).toBe("purchase theme");
	});

	it("does not count Pro that was already owned or restored", async () => {
		proEvents.recordView("icon");
		const request = requestProPurchase();
		await storeOpened();
		store.error(iap.ITEM_ALREADY_OWNED);
		await request;
		await restorePurchases();
		expect(config.HAS_PRO).toBe(true);
		expect(sent()).toEqual(["view icon", "tap icon"]);
	});
});

describe("website purchases", () => {
	beforeEach(() => {
		mocks.external = true;
	});

	it("counts the sale when Pro arrives after checkout", async () => {
		proEvents.recordView("ad");
		await requestProPurchase();
		expect(sent()).toEqual(["view ad", "tap ad"]);
		enablePro();
		expect(sent().at(-1)).toBe("purchase ad");
	});

	it("does not count an account that already has Pro", async () => {
		mocks.user = { acode_pro: true };
		proEvents.recordView("ad");
		await requestProPurchase();
		expect(config.HAS_PRO).toBe(true);
		expect(sent()).toEqual(["view ad", "tap ad"]);
	});
});

it.each([
	["Android", false],
	["iOS", true],
])("sends only the event, its source and %s, without cookies", (platform, isIOS) => {
	mocks.platform.isIOS = isIOS;
	proEvents.recordView("ad");
	const [url, options] = fetch.mock.calls[0];
	expect(url).toBe("https://example.test/api/pro-events");
	expect(options.credentials).toBe("omit");
	expect(JSON.parse(options.body)).toEqual({
		event: "view",
		source: "ad",
		platform,
	});
});

it("sends nothing from debug builds", () => {
	BuildInfo.debug = true;
	proEvents.recordView("ad");
	expect(fetch).not.toHaveBeenCalled();
});

it("keeps working offline", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	fetch.mockRejectedValue(new TypeError("Failed to fetch"));
	proEvents.recordView("ad");
	await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
});

function sent() {
	return fetch.mock.calls.map(([, { body }]) => {
		const { event, source } = JSON.parse(body);
		return `${event} ${source}`;
	});
}

/** It opens after a look at the purchases that were already made. */
async function storeOpened() {
	await vi.waitFor(() => expect(iap.purchase).toHaveBeenCalledOnce());
	iap.purchase.mockClear();
}
