import fs from "node:fs";
import { expect, it, vi } from "vitest";

const source = fs.readFileSync("src/pages/plugin/plugin.js", "utf8");
const start = source.indexOf("async function loadAd()");
const end = source.indexOf("async function getPurchase", start);

it.each([
	["the ad check fails", { ready: vi.fn().mockRejectedValue(new Error()) }],
	["the ad fails to load", { load: vi.fn().mockRejectedValue(new Error()) }],
	["the ad loads", {}],
])("never fails the install when %s", async (_, ads) => {
	await expect(createAds(ads).loadAd()).resolves.toBeUndefined();
});

it("does not load another ad when one is ready", async () => {
	const load = vi.fn();
	await createAds({ ready: async () => true, load }).loadAd();
	expect(load).not.toHaveBeenCalled();
});

it("neither loads nor shows an ad for a paid plugin", async () => {
	const ready = vi.fn(async () => false);
	const load = vi.fn();
	const { loadAd, showAdAfter, show } = createAds({ ready, load, price: 2 });
	await showAdAfter(loadAd());
	expect(ready).not.toHaveBeenCalled();
	expect(load).not.toHaveBeenCalled();
	expect(show).not.toHaveBeenCalled();
});

it("shows the ad once it has loaded, unless the page was closed", async () => {
	const open = createAds({});
	let finishLoading;
	const shown = open.showAdAfter(
		new Promise((resolve) => {
			finishLoading = resolve;
		}),
	);
	expect(open.show).not.toHaveBeenCalled();
	finishLoading();
	await shown;
	expect(open.show).toHaveBeenCalledOnce();

	const closed = createAds({ cancelled: true });
	await closed.showAdAfter(closed.loadAd());
	expect(closed.show).not.toHaveBeenCalled();
});

function createAds({
	ready = async () => false,
	load = async () => {},
	price = 0,
	cancelled = false,
}) {
	const show = vi.fn();
	const ads = new Function(
		"helpers",
		"isInterstitialReady",
		"loadInterstitial",
		"plugin",
		"cancelled",
		"console",
		`${source.slice(start, end)}; return { loadAd, showAdAfter };`,
	)(
		{ canShowAds: () => true, showInterstitialIfReady: show },
		ready,
		load,
		{ price },
		cancelled,
		{ warn: vi.fn() },
	);
	return { ...ads, show };
}
