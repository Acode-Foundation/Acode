import { fitGlyph } from "sidebarApps/glyphFit";
import fitIcon, { balanceOpacity } from "utils/fitIcon";
import { describe, expect, it } from "vitest";

describe("fitIcon", () => {
	it("gives square, wide and tall icons the same visible area", () => {
		const areas = [
			[20, 20],
			[1000, 700],
			[14, 18],
		].map(([width, height]) => width * height * fitIcon(width, height) ** 2);

		expect(areas[1]).toBeCloseTo(areas[0]);
		expect(areas[2]).toBeCloseTo(areas[0]);
	});

	it("keeps a very long icon inside its box", () => {
		expect(100 * fitIcon(100, 10)).toBeCloseTo(1);
	});
});

describe("balanceOpacity", () => {
	const opacityAt = (coverage) =>
		Number(balanceOpacity({ width: 10, height: 10, count: coverage * 100 }));

	it("draws thin icons brighter than solid ones", () => {
		expect(opacityAt(0.3)).toBeGreaterThan(opacityAt(0.5));
		expect(opacityAt(0.5)).toBeGreaterThan(opacityAt(0.6));
	});

	it("keeps every icon visible and dimmer than a hovered one", () => {
		expect(opacityAt(1)).toBe(0.5);
		expect(opacityAt(0.05)).toBe(0.8);
	});
});

describe("fitGlyph", () => {
	const metrics = {
		width: 128,
		fontBoundingBoxAscent: 120,
		fontBoundingBoxDescent: 8,
	};
	const bounds = { left: 80, top: 100, width: 64, height: 90, count: 2880 };

	it("scales by the visible part, not the em box", () => {
		const scale = Number(fitGlyph(bounds, metrics)["--glyph-scale"]);

		expect(scale / 128).toBeCloseTo(fitIcon(64, 90), 4);
	});

	it("centres the visible part on its line", () => {
		expect(fitGlyph(bounds, metrics)).toMatchObject({
			"--glyph-x": "0.125em",
			"--glyph-y": "-0.070em",
		});
	});
});
