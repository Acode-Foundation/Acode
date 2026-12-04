// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import Hex from "utils/color/hex";
import { isValidColor } from "utils/color/regex";
import Rgb from "utils/color/rgb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const toColor = vi.fn();
const colorSwatches = loadSourceModule(
	"src/dialogs/colorSwatches.js",
	{
		"utils/color": toColor,
		"utils/color/regex": { isValidColor },
		"utils/helpers": { parseJSON },
	},
	{ tag, document, localStorage },
).default;

describe("colorSwatches", () => {
	beforeEach(() => {
		localStorage.clear();
		toColor.mockReset();
	});

	it("renders stored recent colors and ignores invalid entries", () => {
		localStorage.setItem(
			"__picker_recent",
			JSON.stringify(["#112233", 42, "not a color", "#abcdef"]),
		);
		const swatches = createSwatches();

		expect(swatches.lastUsed).toBe("#112233");
		expect(getSwatchColors(swatches)).toEqual(["#112233", "#abcdef"]);
		expect(swatches.$element.hidden).toBe(false);
	});

	it("falls back to the legacy last picked color as lowercase hex", () => {
		toColor.mockReturnValue({ hex: Hex.fromRgb(new Rgb(18, 52, 86, 0.5)) });
		localStorage.setItem("__picker_last_picked", "rgba(18, 52, 86, 0.5)");

		expect(createSwatches().lastUsed).toBe("#12345680");
		expect(toColor).toHaveBeenCalledWith("rgba(18, 52, 86, 0.5)");
	});

	it("ignores an invalid legacy color", () => {
		localStorage.setItem("__picker_last_picked", "garbage");
		const swatches = createSwatches();
		expect(toColor).not.toHaveBeenCalled();
		expect(swatches.lastUsed).toBeUndefined();
		expect(swatches.$element.hidden).toBe(true);
	});

	it("survives corrupt stored data", () => {
		localStorage.setItem("__picker_recent", "{broken");
		expect(createSwatches().lastUsed).toBeUndefined();
	});

	it("uses the legacy color's format when none was saved", () => {
		toColor.mockReturnValue({ hex: Hex.fromRgb(new Rgb(18, 52, 86, 0.5)) });
		localStorage.setItem("__picker_last_picked", "rgba(18, 52, 86, 0.5)");
		expect(createSwatches().lastRepresentation).toBe("rgba(18, 52, 86, 0.5)");

		localStorage.setItem("__picker_representation", "HSLA");
		expect(createSwatches().lastRepresentation).toBe("HSLA");
	});

	it("moves a confirmed color to the front and remembers its format", () => {
		localStorage.setItem(
			"__picker_recent",
			JSON.stringify(["#111111", "#222222", "#333333"]),
		);
		createSwatches().addRecent("#333333", "HSLA");

		expect(JSON.parse(localStorage.getItem("__picker_recent"))).toEqual([
			"#333333",
			"#111111",
			"#222222",
		]);
		expect(localStorage.getItem("__picker_representation")).toBe("HSLA");
	});

	it("keeps at most eight recent colors", () => {
		const colors = Array.from(
			{ length: 8 },
			(value, index) => `#00000${index}`,
		);
		localStorage.setItem("__picker_recent", JSON.stringify(colors));
		createSwatches().addRecent("#ffffff", "HEX");

		const recent = JSON.parse(localStorage.getItem("__picker_recent"));
		expect(recent).toHaveLength(8);
		expect(recent[0]).toBe("#ffffff");
	});

	it("marks the swatch matching the current color and selects on click", () => {
		localStorage.setItem(
			"__picker_recent",
			JSON.stringify(["#112233", "#abcdef"]),
		);
		const onSelect = vi.fn();
		const swatches = createSwatches({ current: "#abcdef", onSelect });
		swatches.update();

		const $active = swatches.$element.querySelectorAll(".swatch.active");
		expect([...$active].map(($swatch) => $swatch.dataset.color)).toEqual([
			"#abcdef",
		]);

		swatches.$element.querySelector(".swatch").click();
		expect(onSelect).toHaveBeenCalledWith("#112233");
	});
});

function createSwatches({ current = "#000000", onSelect = vi.fn() } = {}) {
	return colorSwatches({ getColor: () => current, onSelect });
}

function getSwatchColors(swatches) {
	return [...swatches.$element.querySelectorAll(".swatch")].map(
		($swatch) => $swatch.dataset.color,
	);
}

function parseJSON(value) {
	if (!value) return null;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}
