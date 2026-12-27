// @vitest-environment happy-dom

import fs from "node:fs";
import { expect, it, vi } from "vitest";

const source = fs.readFileSync("src/pages/plugin/plugin.js", "utf8");
const start = source.indexOf("async function loadAd(el)");
const end = source.indexOf("async function getPurchase", start);

it.each([
	["the ad check fails", { ready: vi.fn().mockRejectedValue(new Error()) }],
	["the ad fails to load", { load: vi.fn().mockRejectedValue(new Error()) }],
	["the ad loads", {}],
])("restores the button and never fails the install when %s", async (_, ads) => {
	const $button = createButton();
	await expect(createLoadAd(ads)($button)).resolves.toBeUndefined();
	expect($button.innerHTML).toBe('<i class="icon"></i>Install');
	expect($button.disabled).toBe(false);
});

it("ignores a second tap while an ad loads", async () => {
	const $button = createButton();
	let finishLoading;
	const load = vi.fn(
		() =>
			new Promise((resolve) => {
				finishLoading = resolve;
			}),
	);
	const loadAd = createLoadAd({ load });
	const taps = [];
	$button.onclick = () => taps.push(loadAd($button));
	$button.click();
	$button.click();
	await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
	expect($button.textContent).toBe("Loading...");
	$button.click();
	finishLoading();
	await Promise.all(taps);
	expect(taps).toHaveLength(1);
	expect($button.innerHTML).toBe('<i class="icon"></i>Install');
});

it("keeps the button's label when an ad is ready", async () => {
	const $button = createButton();
	const load = vi.fn();
	const loading = createLoadAd({ ready: async () => true, load })($button);
	expect($button.textContent).toBe("Install");
	await loading;
	expect(load).not.toHaveBeenCalled();
	expect($button.innerHTML).toBe('<i class="icon"></i>Install');
});

it("loads nothing for an install started without a button", async () => {
	const ready = vi.fn(async () => false);
	const load = vi.fn();
	await expect(
		createLoadAd({ ready, load })(undefined),
	).resolves.toBeUndefined();
	expect(ready).not.toHaveBeenCalled();
	expect(load).not.toHaveBeenCalled();
});

function createButton() {
	const $button = document.createElement("button");
	$button.innerHTML = '<i class="icon"></i>Install';
	return $button;
}

function createLoadAd({ ready = async () => false, load = async () => {} }) {
	return new Function(
		"helpers",
		"isInterstitialReady",
		"loadInterstitial",
		"strings",
		"console",
		`${source.slice(start, end)}; return loadAd;`,
	)(
		{ canShowAds: () => true },
		ready,
		load,
		{ "loading...": "Loading..." },
		{ warn: vi.fn() },
	);
}
