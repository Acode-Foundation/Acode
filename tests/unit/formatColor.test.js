import formatColor from "dialogs/formatColor";
import { describe, expect, it } from "vitest";

describe("formatColor", () => {
	it("omits alpha for opaque colors", () => {
		const color = createColor(1);
		expect(formatColor(color, "HEXA")).toBe("#ff0000");
		expect(formatColor(color, "RGBA")).toBe("rgb(255, 0, 0)");
		expect(formatColor(color, "HSLA")).toBe("hsl(0, 100%, 50%)");
	});

	it("keeps faint colors translucent", () => {
		const color = createColor(1 / 255);
		expect(formatColor(color, "HEX")).toBe("#ff000001");
		expect(formatColor(color, "RGBA")).toBe("rgba(255, 0, 0, 0.004)");
	});

	it("uses two decimals when they keep the 8-bit channel", () => {
		expect(formatColor(createColor(128 / 255), "RGBA")).toBe(
			"rgba(255, 0, 0, 0.5)",
		);
		expect(formatColor(createColor(0.25), "HSLA")).toBe(
			"hsla(0, 100%, 50%, 0.25)",
		);
	});

	it("round-trips every 8-bit alpha through rgba()", () => {
		for (let channel = 0; channel < 255; channel++) {
			const formatted = formatColor(createColor(channel / 255), "RGBA");
			const [, alpha] = formatted.match(/^rgba\(255, 0, 0, ([\d.]+)\)$/);
			expect(Math.round(Number(alpha) * 255)).toBe(channel);
		}
	});

	it("keeps one decimal in HSL so the color round-trips", () => {
		const color = {
			a: 1,
			toHEXA: () => ["12", "34", "56"],
			toRGBA: () => [18, 52, 86, 1],
			toHSLA: () => [210, 65.38461538461539, 20.392156862745097, 1],
		};
		expect(formatColor(color, "HSLA")).toBe("hsl(210, 65.4%, 20.4%)");
	});

	it("snaps typed alpha to its 8-bit channel", () => {
		expect(formatColor(createColor(0.0055), "RGBA")).toBe(
			"rgba(255, 0, 0, 0.004)",
		);
	});

	it("treats alpha that rounds to 255 as opaque in every format", () => {
		const color = createColor(0.999);
		expect(formatColor(color, "HEX")).toBe("#ff0000");
		expect(formatColor(color, "RGBA")).toBe("rgb(255, 0, 0)");
		expect(formatColor(color, "HSLA")).toBe("hsl(0, 100%, 50%)");
	});
});

function createColor(alpha) {
	return {
		a: alpha,
		toHEXA: () => ["FF", "00", "00", "IGNORED"],
		toRGBA: () => [255, 0, 0, alpha],
		toHSLA: () => [0, 100, 50, alpha],
	};
}
