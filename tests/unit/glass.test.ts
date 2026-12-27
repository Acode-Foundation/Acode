import { afterEach, describe, expect, it, vi } from "vitest";

const TINT = {
	page: "243, 244, 251",
	floating: "255, 255, 255",
	backdropFilter: "brightness(0.45)",
	unfilteredOpacity: 0.88,
};
const BLURRED =
	":root {--glass-color: rgba(255, 255, 255, 0.68);--glass-page-color: rgba(243, 244, 251, 0.72);--glass-filter: blur(18px) saturate(1.6) brightness(0.45);}";
const PLAIN = ":root {--glass-color: rgba(255, 255, 255, 0.88);}";

interface Device {
	isIOS?: boolean;
	sdk?: number;
	memory?: number;
	supportsBlur?: boolean;
	reducedTransparency?: boolean;
	iosReducedTransparency?: boolean;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
});

describe("getGlassStyles", () => {
	it.each<[string, Device]>([
		["iPhones", { isIOS: true }],
		["recent Android phones with enough memory", { sdk: 34, memory: 8 }],
	])("blurs on %s", async (name, device) => {
		expect(await getStyles(TINT, device)).toBe(BLURRED);
	});

	it.each<[string, Device]>([
		["Android 11 and older", { sdk: 30, memory: 8 }],
		["phones low on memory", { sdk: 34, memory: 2 }],
		["phones that don't report memory", { sdk: 34 }],
		["web views without backdrop-filter", { isIOS: true, supportsBlur: false }],
	])("keeps pages solid on %s", async (name, device) => {
		expect(await getStyles(TINT, device)).toBe(PLAIN);
	});

	it.each<[string, Device]>([
		["Android", { sdk: 34, memory: 8, reducedTransparency: true }],
		["iPhones", { isIOS: true, iosReducedTransparency: true }],
	])("stays solid when %s reduce transparency", async (name, device) => {
		expect(await getStyles(TINT, device)).toBe("");
	});

	it("reports transparency changes from the iOS app and the browser", async () => {
		const window = new EventTarget();
		const mediaQuery = new EventTarget();
		vi.stubGlobal("window", window);
		vi.stubGlobal("matchMedia", () => mediaQuery);
		const { onTransparencyChange } = await import("theme/glass");
		const listener = vi.fn();
		onTransparencyChange(listener);

		window.dispatchEvent(new Event("reducetransparencychange"));
		mediaQuery.dispatchEvent(new Event("change"));

		expect(listener).toHaveBeenCalledTimes(2);
	});

	it("leaves other themes alone", async () => {
		expect(await getStyles(null, { isIOS: true })).toBe("");
	});
});

async function getStyles(tint: typeof TINT | null, device: Device) {
	const { isIOS = false, sdk = 0, memory, supportsBlur = true } = device;
	vi.doMock("lib/platform", () => ({ default: { isIOS } }));
	vi.stubGlobal("ANDROID_SDK_INT", sdk);
	vi.stubGlobal("navigator", { deviceMemory: memory });
	vi.stubGlobal("CSS", { supports: () => supportsBlur });
	vi.stubGlobal("window", {
		REDUCE_TRANSPARENCY: device.iosReducedTransparency,
	});
	vi.stubGlobal("matchMedia", () => ({
		matches: device.reducedTransparency ?? false,
	}));
	const { default: getGlassStyles } = await import("theme/glass");
	return getGlassStyles(tint);
}
