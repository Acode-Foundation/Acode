// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25);
const config = { HAS_PRO: false };
const ad = { isReady: vi.fn(async () => true), show: vi.fn() };
const canShowAds = vi.fn(() => true);
const ProPage = vi.fn(async () => false);
const recordView = vi.fn();
vi.mock("lib/config", () => ({ default: config }));
vi.mock("lib/adRewards", () => ({ default: { canShowAds } }));
vi.mock("lib/startAd", () => ({
	isInterstitialReady: ad.isReady,
	requestBannerForPage: vi.fn(),
	showInterstitial: async () => {
		if (!(await ad.isReady())) return false;
		return ad.show() !== false;
	},
}));
vi.mock("lib/proEvents", () => ({ default: { recordView } }));
vi.mock("lib/fileIcons", () => ({ default: {} }));
vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("pages/pro/pro", () => ({ default: ProPage }));

const { default: proPrompt, shouldPrompt } = await import("lib/proPrompt");
const { default: helpers } = await import("utils/helpers");
const { default: openProPage } = await import("pages/pro");

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
	vi.clearAllMocks();
	localStorage.clear();
	config.HAS_PRO = false;
	canShowAds.mockReturnValue(true);
	ad.isReady.mockResolvedValue(true);
});

describe("shouldPrompt", () => {
	const due = { firstAd: NOW - 7 * DAY, ads: 3, views: 0, lastView: 0 };

	it("is due after a week and three ads", () => {
		expect(shouldPrompt(due, NOW)).toBe(true);
		expect(shouldPrompt({ ...due, ads: 2 }, NOW)).toBe(false);
		expect(shouldPrompt({ ...due, firstAd: NOW - 6 * DAY }, NOW)).toBe(false);
	});

	it.each([
		[1, 30],
		[2, 60],
		[3, 120],
		[9, 120],
	])("after %i views waits %i days", (views, days) => {
		const state = { ...due, firstAd: 0, views };
		expect(
			shouldPrompt({ ...state, lastView: NOW - days * DAY + 1 }, NOW),
		).toBe(false);
		expect(shouldPrompt({ ...state, lastView: NOW - days * DAY }, NOW)).toBe(
			true,
		);
	});
});

describe("a full-screen ad break", () => {
	it("gives one break in a while to the Pro page, and the rest to ads", async () => {
		const shown = [];
		ad.show.mockImplementation(() => shown.push("ad"));
		ProPage.mockImplementation(async () => shown.push("pro"));
		for (let day = 0; day < 365; day++) {
			// A minute later each day, as waiting below moves the clock slightly.
			vi.setSystemTime(NOW + day * (DAY + 60_000));
			await helpers.showInterstitialIfReady();
			await vi.waitFor(() => expect(shown).toHaveLength(day + 1));
			await openPageSettles();
		}
		const days = shown.flatMap((kind, day) => (kind === "pro" ? [day] : []));
		expect(days).toEqual([7, 37, 97, 217, 337]);
		expect(recordView.mock.calls).toEqual(days.map(() => ["ad"]));
	});

	it("starts over when the user opens the Pro page themselves", async () => {
		makeDue();
		await openProPage();
		expect(proPrompt.isDue()).toBe(false);
		await helpers.showInterstitialIfReady();
		expect(ad.show).toHaveBeenCalledOnce();
		expect(ProPage).toHaveBeenCalledOnce();
	});

	it.each([
		["the user has Pro", () => (config.HAS_PRO = true)],
		["an ad-free pass is active", () => canShowAds.mockReturnValue(false)],
		["no ad was ready", () => ad.isReady.mockResolvedValue(false)],
	])("shows nothing when %s", async (reason, arrange) => {
		makeDue();
		arrange();
		expect(await helpers.showInterstitialIfReady()).toBe(false);
		expect(ProPage).not.toHaveBeenCalled();
		expect(ad.show).not.toHaveBeenCalled();
	});

	it("does not count an ad that failed to show", async () => {
		ad.show.mockReturnValueOnce(false);
		expect(await helpers.showInterstitialIfReady()).toBe(false);
		expect(localStorage.getItem("proPrompt")).toBeNull();
	});

	it("falls back to ads when the stored state is corrupt", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		localStorage.setItem("proPrompt", "{");
		await helpers.showInterstitialIfReady();
		expect(ad.show).toHaveBeenCalledOnce();
	});
});

function makeDue() {
	localStorage.setItem(
		"proPrompt",
		JSON.stringify({ firstAd: NOW - 30 * DAY, ads: 5 }),
	);
	expect(proPrompt.isDue()).toBe(true);
}

/** Lets a closed page clear itself, so that the next one can open. */
async function openPageSettles() {
	for (let tick = 0; tick < 5; tick++) await Promise.resolve();
}
