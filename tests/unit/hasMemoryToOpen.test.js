// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/adRewards", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("lib/fileIcons", () => ({ default: {} }));
vi.mock("lib/startAd", () => ({
	interstitialAd: null,
	requestBannerForPage: vi.fn(),
}));

const { default: helpers } = await import("utils/helpers");

describe("hasMemoryToOpen", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("asks the device for several times the file's size", () => {
		const hasDeviceMemoryFor = vi.fn(() => false);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		expect(helpers.hasMemoryToOpen({ length: 100 })).toBe(false);
		expect(hasDeviceMemoryFor).toHaveBeenCalledWith(800);
	});

	it("reads the size field providers may report instead of length", () => {
		const hasDeviceMemoryFor = vi.fn(() => true);
		vi.stubGlobal("Android", { hasDeviceMemoryFor });
		expect(helpers.hasMemoryToOpen({ size: 10 })).toBe(true);
		expect(hasDeviceMemoryFor).toHaveBeenCalledWith(80);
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
