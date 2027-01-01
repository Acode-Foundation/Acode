import * as proProductId from "lib/proProductId";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/**
 * @param {{hasPro: boolean, cached?: boolean}} start
 */
function setup({ hasPro, cached = false }) {
	let answer;
	let fail;
	const storage = new Map(cached ? [["acode_pro", "true"]] : []);
	const config = { HAS_PRO: hasPro };
	const enablePro = vi.fn(() => {
		config.HAS_PRO = true;
	});
	const { default: verifyProPurchase, PRO_CHECK_TIMEOUT_MS } = loadSourceModule(
		"src/lib/verifyProPurchase.js",
		{
			"utils/helpers": {
				__esModule: true,
				default: {
					promisify: (fn) =>
						new Promise((resolve, reject) => fn(resolve, reject)),
				},
			},
			"./config": { __esModule: true, default: config },
			"./platform": { __esModule: true, default: { isIOS: false } },
			"./proProductId": proProductId,
			"./removeAds": { enablePro },
		},
		{
			setTimeout,
			clearTimeout,
			navigator: { onLine: true },
			localStorage: {
				getItem: (key) => storage.get(key) ?? null,
				setItem: (key, value) => storage.set(key, value),
				removeItem: (key) => storage.delete(key),
			},
			iap: {
				PURCHASE_STATE_PURCHASED: 1,
				startConnection: (resolve) => resolve(),
				// The store answers whenever the test decides.
				getPurchases: (resolve, reject) => {
					answer = resolve;
					fail = reject;
				},
			},
		},
	);
	const logger = { log: vi.fn() };
	return {
		config,
		storage,
		enablePro,
		check: verifyProPurchase(true, logger),
		answer: async (owned, productId = "acode_pro_new") => {
			while (!answer) await Promise.resolve();
			answer(owned ? [{ purchaseState: 1, productIds: [productId] }] : []);
			await vi.advanceTimersByTimeAsync(0);
		},
		fail: async () => {
			while (!fail) await Promise.resolve();
			fail(new Error("store error"));
			await vi.advanceTimersByTimeAsync(0);
		},
		timeOut: () => vi.advanceTimersByTimeAsync(PRO_CHECK_TIMEOUT_MS),
	};
}

it("applies a purchase that arrives after the timeout, including notifying the app", async () => {
	const f = setup({ hasPro: false });
	await f.timeOut();
	await f.check;
	expect(f.config.HAS_PRO).toBe(false);

	await f.answer(true);
	expect(f.config.HAS_PRO).toBe(true);
	expect(f.enablePro).toHaveBeenCalledOnce();
	expect(f.storage.get("acode_pro")).toBe("true");
});

it("keeps Pro for owners of the original product", async () => {
	const f = setup({ hasPro: false });
	await f.answer(true, "acode_pro");
	await f.check;
	expect(f.config.HAS_PRO).toBe(true);
	expect(f.storage.get("acode_pro")).toBe("true");
});

it("does not take another product for Pro", async () => {
	const f = setup({ hasPro: false });
	await f.answer(true, "acode_pro_theme");
	await f.check;
	expect(f.config.HAS_PRO).toBe(false);
});

it("clears a revoked cached purchase even when the result is late", async () => {
	const f = setup({ hasPro: true, cached: true });
	await f.timeOut();
	await f.answer(false);

	// Too late to change this session, but the next offline launch is not Pro.
	expect(f.config.HAS_PRO).toBe(true);
	expect(f.storage.has("acode_pro")).toBe(false);
});

it("downgrades a revoked cached purchase when the result is in time", async () => {
	const f = setup({ hasPro: true, cached: true });
	await f.answer(false);
	await f.check;
	expect(f.config.HAS_PRO).toBe(false);
	expect(f.storage.has("acode_pro")).toBe(false);
});

it("keeps Pro and its cache when a purchase or login upgraded the session meanwhile", async () => {
	const f = setup({ hasPro: false });
	f.config.HAS_PRO = true;
	f.storage.set("acode_pro", "true");
	await f.answer(false);
	await f.check;
	expect(f.config.HAS_PRO).toBe(true);
	expect(f.storage.get("acode_pro")).toBe("true");
});

it.each([
	["the store answers", (f) => f.answer(false), true],
	["the store is too slow", (f) => f.timeOut(), false],
	["the store fails", (f) => f.fail(), false],
])("tells whether the result is final when %s", async (name, settle, isFinal) => {
	const f = setup({ hasPro: false });
	await settle(f);
	expect(await f.check).toBe(isFinal);
});
