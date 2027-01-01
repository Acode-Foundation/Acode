// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ isIOS: false }));
vi.mock("lib/platform", () => ({ default: platform }));
vi.mock("lib/config", () => ({
	default: { API_BASE: "https://example.test/api" },
}));
vi.mock("utils/helpers", () => ({
	default: {
		parseJSON: (text) => JSON.parse(text),
		promisify: (fn) => new Promise((resolve, reject) => fn(resolve, reject)),
	},
}));

const MINUTE = 60_000;
const PENDING = [
	{ productIds: ["sku"], purchaseState: 2, purchaseToken: "token" },
];
const PURCHASED = [
	{ productIds: ["sku"], purchaseState: 1, purchaseToken: "token" },
];
const item = {
	productId: "sku",
	name: "My plugin",
	pluginId: "plugin",
	purchaseToken: "token",
};
let store;
let changes;
let purchases;
let serverStatus;

beforeEach(async () => {
	vi.useFakeTimers();
	localStorage.clear();
	platform.isIOS = false;
	purchases = PENDING;
	serverStatus = 403;
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal("BuildInfo", { packageName: "app" });
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({ status: serverStatus })),
	);
	vi.stubGlobal("iap", {
		PURCHASE_STATE_PURCHASED: 1,
		PURCHASE_STATE_PENDING: 2,
		getPurchases: vi.fn((success) => success(purchases)),
	});
	await launch();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function launch() {
	vi.resetModules();
	store = await import("lib/purchaseWatch");
	changes = [];
	store.onPurchaseChange(({ name }, state) => changes.push([name, state]));
}

describe("a pending payment", () => {
	it("is reported once when it fails, and not asked for any more", async () => {
		store.watchPurchase({ ...item, pending: true });
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		expect(changes).toEqual([]);
		purchases = [];
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		expect(changes).toEqual([["My plugin", "failed"]]);
		expect(iap.getPurchases).toHaveBeenCalledTimes(4);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("is reported when it succeeds, and then only watched at a start", async () => {
		store.watchPurchase({ ...item, pending: true });
		purchases = PURCHASED;
		await vi.advanceTimersByTimeAsync(3 * MINUTE);
		expect(changes).toEqual([["My plugin", "purchased"]]);
		expect(iap.getPurchases).toHaveBeenCalledOnce();
	});

	it("is reported as successful if the store tells the app first", () => {
		store.watchPurchase({ ...item, pending: true });
		store.watchPurchase({ ...item, pending: false });
		store.watchPurchase({ ...item, pending: false });
		expect(changes).toEqual([["My plugin", "purchased"]]);
	});

	it("is noticed if it failed while the app was closed", async () => {
		store.watchPurchase({ ...item, pending: true });
		purchases = [];
		await launch();
		vi.setSystemTime(Date.now() + MINUTE);
		await store.default();
		expect(changes).toEqual([["My plugin", "failed"]]);
	});

	it("isn't mistaken for the one that failed before it", async () => {
		store.watchPurchase({ ...item, pending: true });
		await vi.advanceTimersByTimeAsync(MINUTE - 1000);
		purchases = [];
		store.watchPurchase({ ...item, pending: true });
		await vi.advanceTimersByTimeAsync(2000);
		expect(changes).toEqual([]);
	});

	it.each([
		[
			"Google Play can't answer",
			() => iap.getPurchases.mockImplementation((_success, fail) => fail(2)),
		],
		[
			"the device is offline",
			() => vi.spyOn(navigator, "onLine", "get").mockReturnValue(false),
		],
	])("is kept while %s", async (_name, arrange) => {
		purchases = [];
		arrange();
		store.watchPurchase({ ...item, pending: true });
		await vi.advanceTimersByTimeAsync(2 * MINUTE);
		expect(changes).toEqual([]);
		vi.restoreAllMocks();
		iap.getPurchases = (success) => success([]);
		await vi.advanceTimersByTimeAsync(MINUTE);
		expect(changes).toEqual([["My plugin", "failed"]]);
	});

	it("isn't watched on the App Store, which doesn't list it", async () => {
		platform.isIOS = true;
		purchases = [];
		store.watchPurchase({ ...item, pending: true });
		await vi.advanceTimersByTimeAsync(2 * MINUTE);
		expect(changes).toEqual([]);
	});
});

describe("a completed purchase", () => {
	beforeEach(() => {
		store.watchPurchase({ ...item, pending: false });
		purchases = [];
	});

	it("isn't checked right after it was made", async () => {
		await store.default();
		expect(iap.getPurchases).not.toHaveBeenCalled();
	});

	it("is reported once if the server confirms that it was taken back", async () => {
		await vi.advanceTimersByTimeAsync(MINUTE);
		await Promise.all([store.default(), store.default()]);
		await store.default();
		expect(changes).toEqual([["My plugin", "refunded"]]);
		expect(fetch.mock.calls[0]).toEqual([
			"https://example.test/api/plugin/download/plugin?package=app",
			{ method: "HEAD", headers: { "X-Purchase-Token": "token" } },
		]);
	});

	it("stays watched if it belongs to another Google account", async () => {
		serverStatus = 200;
		await vi.advanceTimersByTimeAsync(MINUTE);
		await store.default();
		expect(changes).toEqual([]);
		serverStatus = 403;
		await store.default();
		expect(changes).toEqual([["My plugin", "refunded"]]);
	});

	it("is checked again later if the server can't tell", async () => {
		serverStatus = 503;
		await vi.advanceTimersByTimeAsync(MINUTE);
		await store.default();
		expect(changes).toEqual([]);
		serverStatus = 403;
		await store.default();
		expect(changes).toEqual([["My plugin", "refunded"]]);
	});

	it("isn't reported if it was bought again during the check", async () => {
		await vi.advanceTimersByTimeAsync(MINUTE);
		fetch.mockImplementation(async () => {
			store.watchPurchase({ ...item, pending: false });
			return { status: 403 };
		});
		await store.default();
		expect(changes).toEqual([]);
	});

	it("needs no server for Pro, which every start checks anyway", async () => {
		localStorage.clear();
		store.watchPurchase({
			productId: "acode_pro_new",
			name: "Acode Pro",
			pending: false,
		});
		await vi.advanceTimersByTimeAsync(MINUTE);
		await store.default();
		expect(changes).toEqual([["Acode Pro", "refunded"]]);
		expect(fetch).not.toHaveBeenCalled();
	});
});
