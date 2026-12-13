// @vitest-environment happy-dom
import { INSTALL_SOURCE_PLAY } from "utils/installSource";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn(() => Promise.resolve());
const platform = { isIOS: false };
vi.mock("native/review", () => ({ default: { request } }));
vi.mock("lib/platform", () => ({ default: platform }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 11);
const engaged = {
	firstUse: NOW - 30 * DAY,
	lastActiveDay: "",
	activeDays: 10,
	saves: 50,
	prompts: 0,
	lastPrompt: 0,
	rated: false,
};

describe("shouldPrompt", () => {
	it("asks an engaged user who has never been asked", async () => {
		const { shouldPrompt } = await import("lib/reviewPrompt");
		expect(shouldPrompt(engaged, NOW)).toBe(true);
	});

	it.each([
		["is new", { firstUse: NOW - 2 * DAY }],
		["has used it on few days", { activeDays: 2 }],
		["has saved little", { saves: 3 }],
		["was asked recently", { prompts: 1, lastPrompt: NOW - 30 * DAY }],
		["was asked the maximum number of times", { prompts: 3 }],
		["already rated", { rated: true }],
	])("does not ask a user who %s", async (description, change) => {
		const { shouldPrompt } = await import("lib/reviewPrompt");
		expect(shouldPrompt({ ...engaged, ...change }, NOW)).toBe(false);
	});

	it("asks again once the cooldown has passed", async () => {
		const { shouldPrompt } = await import("lib/reviewPrompt");
		const state = { ...engaged, prompts: 1, lastPrompt: NOW - 121 * DAY };
		expect(shouldPrompt(state, NOW)).toBe(true);
	});
});

describe("recordSave", () => {
	beforeEach(resetReviewState);
	afterEach(clearReviewState);

	it("shows the review sheet once per session for an engaged user", async () => {
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).toHaveBeenCalledTimes(1);
		const state = JSON.parse(localStorage.getItem("reviewPrompt"));
		expect(state).toMatchObject({ prompts: 1, saves: 52 });
		expect(state.lastPrompt).toBeGreaterThan(NOW);
	});

	it("never asks outside a Play Store install", async () => {
		window.appInstallSource = "org.fdroid.fdroid";
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).not.toHaveBeenCalled();
	});

	it("treats users who rated through the old dialog as rated", async () => {
		localStorage.setItem("dontAskForRating", "true");
		const { rated, ...legacy } = engaged;
		localStorage.setItem("reviewPrompt", JSON.stringify(legacy));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).not.toHaveBeenCalled();
	});

	it("keeps the legacy rating flag when stored state says otherwise", async () => {
		localStorage.setItem("dontAskForRating", "true");
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).not.toHaveBeenCalled();
	});

	it("asks iOS users without a Play Store install", async () => {
		platform.isIOS = true;
		window.appInstallSource = "unknown";
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).toHaveBeenCalledTimes(1);
	});

	it("waits for another save when the app is hidden", async () => {
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");
		const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();
		expect(request).not.toHaveBeenCalled();

		hidden.mockReturnValue(false);
		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();
		expect(request).toHaveBeenCalledTimes(1);
	});

	it("keeps the allowance when the store rejects the request", async () => {
		request.mockRejectedValueOnce(new Error("Review is unavailable"));
		localStorage.setItem("reviewPrompt", JSON.stringify(engaged));
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		expect(request).toHaveBeenCalledTimes(1);
		const state = JSON.parse(localStorage.getItem("reviewPrompt"));
		expect(state).toMatchObject({ prompts: 0, lastPrompt: 0 });
	});

	it("counts a new active day when saving without relaunching", async () => {
		localStorage.setItem(
			"reviewPrompt",
			JSON.stringify({ ...engaged, lastActiveDay: "", activeDays: 4 }),
		);
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordSave();
		reviewPrompt.recordSave();
		await vi.runAllTimersAsync();

		const state = JSON.parse(localStorage.getItem("reviewPrompt"));
		expect(state.activeDays).toBe(5);
		expect(request).toHaveBeenCalledTimes(1);
	});
});

describe("recordLaunch", () => {
	beforeEach(resetReviewState);
	afterEach(clearReviewState);

	it("counts the day the app launches", async () => {
		localStorage.setItem(
			"reviewPrompt",
			JSON.stringify({ ...engaged, lastActiveDay: "", activeDays: 4 }),
		);
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordLaunch();

		const state = JSON.parse(localStorage.getItem("reviewPrompt"));
		expect(state.activeDays).toBe(5);
	});

	it("does not track unsupported installs", async () => {
		window.appInstallSource = "org.fdroid.fdroid";
		const { default: reviewPrompt } = await import("lib/reviewPrompt");

		reviewPrompt.recordLaunch();

		expect(localStorage.getItem("reviewPrompt")).toBeNull();
	});
});

function resetReviewState() {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.resetModules();
	request.mockClear();
	localStorage.clear();
	window.appInstallSource = INSTALL_SOURCE_PLAY;
	platform.isIOS = false;
}

function clearReviewState() {
	vi.useRealTimers();
	delete window.appInstallSource;
}
