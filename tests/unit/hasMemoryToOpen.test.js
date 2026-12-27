// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/adRewards", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("lib/fileIcons", () => ({ default: {} }));
vi.mock("lib/startAd", () => ({
	isInterstitialReady: vi.fn(),
	requestBannerForPage: vi.fn(),
	showInterstitial: vi.fn(),
}));

const { default: helpers } = await import("utils/helpers");

it("recognises memory errors from the WebView, JavaScript and Android", () => {
	for (const error of [
		new Error("OutOfMemoryError: the file is too large to read"),
		new RangeError("Array buffer allocation failed"),
		"java.lang.OutOfMemoryError: Failed to allocate",
	]) {
		expect(helpers.isMemoryError(error)).toBe(true);
	}
	expect(helpers.isMemoryError(new Error("Path not found"))).toBe(false);
});

describe("hasMemoryToOpen", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("asks the device for several times the file's size", () => {
		const hasDeviceMemoryFor = vi.fn(() => false);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		expect(helpers.hasMemoryToOpen({ length: 10_000_000 })).toBe(false);
		expect(hasDeviceMemoryFor).toHaveBeenCalledWith(80_000_000);
	});

	it("reads the size field providers may report instead of length", () => {
		const hasDeviceMemoryFor = vi.fn(() => true);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		expect(helpers.hasMemoryToOpen({ size: 10_000_000 })).toBe(true);
		expect(hasDeviceMemoryFor).toHaveBeenCalledWith(80_000_000);
	});

	it("opens small files even when the device reports no memory to spare", () => {
		const hasDeviceMemoryFor = vi.fn(() => false);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		for (const length of [0, 1_000, 5_000_000]) {
			expect(helpers.hasMemoryToOpen({ length })).toBe(true);
		}
		expect(hasDeviceMemoryFor).not.toHaveBeenCalled();
	});

	it("lets files of unknown size through without asking", () => {
		const hasDeviceMemoryFor = vi.fn(() => false);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		for (const stat of [null, undefined, {}, { length: Number.NaN }]) {
			expect(helpers.hasMemoryToOpen(stat)).toBe(true);
		}
		expect(hasDeviceMemoryFor).not.toHaveBeenCalled();
	});

	it("lets files through where the device can't be asked", () => {
		vi.stubGlobal("Android", undefined);
		expect(helpers.hasMemoryToOpen({ length: 1e9 })).toBe(true);
	});
});
