import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("../../src/lib/bannerVisibilityController.mjs", () => ({
	BANNER_SUPPRESSION_REASON: { REWARDED_PASS: "rewarded-pass" },
	bannerVisibilityController: {
		isSuppressed: (reason) => suppressions.has(reason),
		setBanner: vi.fn(),
		setSuppressed: (reason, suppressed) =>
			suppressions[suppressed ? "add" : "delete"](reason),
	},
}));
vi.mock("../../src/lib/config", () => ({ default: { HAS_PRO: false } }));

const HOUR = 60 * 60 * 1000;
const suppressions = new Set();
let ad;
let nativeReady;
let emit;
let ads;

beforeEach(async () => {
	vi.resetModules();
	suppressions.clear();
	vi.useFakeTimers();
	vi.spyOn(console, "warn").mockImplementation(() => {});
	nativeReady = false;
	const listeners = {};
	emit = (event, data) => listeners[event](data);
	ad = {
		on: vi.fn((event, listener) => {
			listeners[event] = listener;
		}),
		isLoaded: vi.fn(async () => nativeReady),
		load: vi.fn(async () => {
			nativeReady = true;
		}),
		show: vi.fn().mockResolvedValue(),
	};
	vi.stubGlobal(
		"window",
		Object.assign(new EventTarget(), { ANDROID_SDK_INT: 34 }),
	);
	vi.stubGlobal(
		"document",
		Object.assign(new EventTarget(), { hidden: false }),
	);
	vi.stubGlobal("navigator", { onLine: true });
	vi.stubGlobal("IS_IOS", false);
	vi.stubGlobal("IS_ANDROID", true);
	vi.stubGlobal("ADMOB_BANNER_ID", "banner");
	vi.stubGlobal("ADMOB_INTERSTITIAL_ID", "interstitial");
	vi.stubGlobal("ADMOB_REWARDED_ID", "rewarded");
	vi.stubGlobal("admob", {
		privacy: {
			gatherConsent: vi.fn().mockResolvedValue({
				consentStatus: "notRequired",
				canRequestAds: true,
			}),
		},
		start: vi.fn().mockResolvedValue(),
		configure: vi.fn().mockResolvedValue(),
		BannerAd: vi.fn(function () {
			return {};
		}),
		InterstitialAd: vi.fn(function () {
			return ad;
		}),
	});
	ads = await import("../../src/lib/startAd.js");
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("does nothing before ads have started", async () => {
	await expect(ads.showInterstitial()).resolves.toBe(false);
	await expect(ads.loadInterstitial()).resolves.toBeUndefined();
	expect(ad.load).not.toHaveBeenCalled();
});

test("shows the preloaded ad and loads the next one when it closes", async () => {
	await start();
	await expect(ads.showInterstitial()).resolves.toBe(true);
	nativeReady = false;
	emit("dismiss");
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
	await expect(ads.isInterstitialReady()).resolves.toBe(true);
});

test("closing an ad keeps one that loaded behind it", async () => {
	await start();
	await ads.showInterstitial();
	nativeReady = false;
	await ads.loadInterstitial();
	emit("dismiss");
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
});

test("an ad break without an ad starts loading one for the next break", async () => {
	ad.load.mockRejectedValueOnce(new Error("no fill"));
	await start();
	await expect(ads.showInterstitial()).resolves.toBe(false);
	await settle();
	expect(ad.show).not.toHaveBeenCalled();
	await expect(ads.showInterstitial()).resolves.toBe(true);
});

test.each([
	["online", () => window],
	["appforeground", () => document],
])("a failed load is retried on %s, but not in quick succession", async (event, target) => {
	ad.load.mockRejectedValue(new Error("offline"));
	await start();
	target().dispatchEvent(new Event(event));
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
	target().dispatchEvent(new Event(event));
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
	vi.advanceTimersByTime(31_000);
	target().dispatchEvent(new Event(event));
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(3);
});

test("a usable ad is not reloaded on resume", async () => {
	await start();
	document.dispatchEvent(new Event("appforeground"));
	await settle();
	expect(ad.load).toHaveBeenCalledOnce();
});

test("an ad-free pass stops reloads until it ends", async () => {
	await start();
	ads.setBannerSuppressed("rewarded-pass", true);
	vi.advanceTimersByTime(HOUR);
	document.dispatchEvent(new Event("appforeground"));
	await settle();
	expect(ad.load).toHaveBeenCalledOnce();
	ads.setBannerSuppressed("rewarded-pass", false);
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
	ads.setBannerSuppressed("rewarded-pass", false);
	await settle();
	expect(ad.load).toHaveBeenCalledTimes(2);
});

test("an expired ad is replaced instead of shown", async () => {
	await start();
	vi.advanceTimersByTime(HOUR);
	await expect(ads.showInterstitial()).resolves.toBe(false);
	await settle();
	expect(ad.show).not.toHaveBeenCalled();
	expect(ad.load).toHaveBeenCalledTimes(2);
	await expect(ads.showInterstitial()).resolves.toBe(true);
});

test("an ad that fails to show is replaced even if native code still holds it", async () => {
	await start();
	await ads.showInterstitial();
	emit("showfail", { message: "failed" });
	await settle();
	expect(nativeReady).toBe(true);
	expect(ad.load).toHaveBeenCalledTimes(2);
});

test.each([
	["rejects", () => ad.show.mockRejectedValue(new Error("not loaded"))],
	["is refused", () => ad.show.mockResolvedValue(false)],
])("reports no ad when showing %s", async (_, arrange) => {
	arrange();
	await start();
	await expect(ads.showInterstitial()).resolves.toBe(false);
});

test("simultaneous loads share one request", async () => {
	await start();
	vi.advanceTimersByTime(HOUR);
	await Promise.all([ads.loadInterstitial(), ads.loadInterstitial()]);
	expect(ad.load).toHaveBeenCalledTimes(2);
});

async function start() {
	await ads.default();
	await settle();
}

async function settle() {
	await vi.advanceTimersByTimeAsync(0);
}
