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
	const button = { textContent: "Install" };
	await expect(createLoadAd(ads)(button)).resolves.toBeUndefined();
	expect(button.textContent).toBe("Install");
});

it("leaves the button alone when an ad is ready", async () => {
	const setText = vi.fn();
	const button = {
		get textContent() {
			return "Install";
		},
		set textContent(text) {
			setText(text);
		},
	};
	const load = vi.fn();
	await createLoadAd({ ready: async () => true, load })(button);
	expect(load).not.toHaveBeenCalled();
	expect(setText).not.toHaveBeenCalled();
});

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
