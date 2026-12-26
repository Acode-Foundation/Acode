// @vitest-environment happy-dom

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("lib/config", () => ({
	default: { API_BASE: "https://acode.app/api" },
}));

const platform = vi.hoisted(() => ({ isIOS: false }));
vi.mock("lib/platform", () => ({ default: platform }));
const settings = vi.hoisted(() => ({ value: {}, update: vi.fn() }));
vi.mock("lib/settings", () => ({ default: settings }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));

import confirm from "dialogs/confirm";

import trackPromotionImpressions from "lib/promotionImpressions";
import getPromotionsURL from "lib/promotions";

let notify;
const observer = {
	observe: vi.fn(),
	unobserve: vi.fn(),
	disconnect: vi.fn(),
};

beforeEach(() => {
	vi.clearAllMocks();
	platform.isIOS = false;
	localStorage.clear();
	settings.value = { countDiscoverViews: false };
	settings.update.mockImplementation(async (changes) => {
		Object.assign(settings.value, changes);
	});
	vi.stubGlobal("strings", {});
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(callback) {
				notify = callback;
				Object.assign(this, observer);
			}
		},
	);
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({ ok: true })),
	);
});
afterEach(() => vi.unstubAllGlobals());

it("reports a promotion only when half of it is visible, then stops observing it", async () => {
	const $first = document.createElement("div");
	const $second = document.createElement("div");
	const stop = trackPromotionImpressions(
		new Map([
			[$first, "first"],
			[$second, "second"],
		]),
	);
	await vi.waitFor(() => expect(observer.observe).toHaveBeenCalledTimes(2));
	expect(confirm).not.toHaveBeenCalled();

	notify([
		{ target: $first, intersectionRatio: 0.2 },
		{ target: $second, intersectionRatio: 0 },
	]);
	expect(fetch).not.toHaveBeenCalled();

	notify([{ target: $first, intersectionRatio: 0.6 }]);
	expect(fetch).toHaveBeenCalledOnce();
	const [url, options] = fetch.mock.calls[0];
	expect(url).toBe("https://acode.app/api/promotions/impressions");
	expect(options.method).toBe("POST");
	expect(JSON.parse(options.body)).toEqual({ id: "first" });
	expect(observer.unobserve).toHaveBeenCalledOnce();
	expect(observer.unobserve.mock.calls[0][0]).toBe($first);

	stop();
	expect(observer.disconnect).toHaveBeenCalledOnce();
});

it.each([
	["counts views after consent", true, 1],
	["counts nothing without consent", false, 0],
])("F-Droid asks once and %s", async (_, allowed, reports) => {
	vi.stubGlobal("__FDROID__", true);
	confirm.mockResolvedValue(allowed);
	const $item = document.createElement("div");
	for (let opened = 1; opened <= 2; opened++) {
		trackPromotionImpressions(new Map([[$item, "first"]]));
		await vi.waitFor(() =>
			expect(observer.observe).toHaveBeenCalledTimes(opened),
		);
	}
	expect(confirm).toHaveBeenCalledOnce();
	notify([{ target: $item, intersectionRatio: 1 }]);
	expect(fetch).toHaveBeenCalledTimes(reports);

	settings.value.countDiscoverViews = false;
	notify([{ target: $item, intersectionRatio: 1 }]);
	expect(fetch).toHaveBeenCalledTimes(reports);
});

it("does not start observing when Settings closes before the answer", async () => {
	vi.stubGlobal("__FDROID__", true);
	let answer;
	confirm.mockReturnValue(
		new Promise((resolve) => {
			answer = resolve;
		}),
	);
	const stop = trackPromotionImpressions(
		new Map([[document.createElement("div"), "first"]]),
	);
	stop();
	answer(true);
	await vi.waitFor(() => expect(settings.update).toHaveBeenCalledOnce());
	await new Promise((resolve) => setTimeout(resolve));
	expect(observer.observe).not.toHaveBeenCalled();
});

it("ignores network failures", async () => {
	const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
	fetch.mockRejectedValueOnce(new Error("offline"));
	const $item = document.createElement("div");
	trackPromotionImpressions(new Map([[$item, "first"]]));
	notify([{ target: $item, intersectionRatio: 1 }]);
	await vi.waitFor(() => expect(debug).toHaveBeenCalledOnce());
	debug.mockRestore();
});

it("names iOS in promotion requests, because its proxy sends Android's origin", () => {
	expect(getPromotionsURL()).toBe("https://acode.app/api/promotions");
	platform.isIOS = true;
	expect(getPromotionsURL()).toBe(
		"https://acode.app/api/promotions?source=app_acode",
	);
	expect(getPromotionsURL("/impressions")).toBe(
		"https://acode.app/api/promotions/impressions?source=app_acode",
	);
});
