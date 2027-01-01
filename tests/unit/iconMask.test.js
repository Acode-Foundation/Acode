import extractMaskAlpha from "utils/iconMask/extractMaskAlpha";
import { describe, expect, it } from "vitest";

const SIZE = 64;
const BLUE = [10, 88, 202];
const WHITE = [255, 255, 255];
const BLACK = [17, 17, 17];
const YELLOW = [255, 193, 7];
const NAVY = [36, 54, 114];

const isGlyph = (x, y) => x >= 26 && x < 38 && y >= 24 && y < 44;
const isTriangle = (x, y) => Math.abs(x - 32) <= y / 2;

describe("extractMaskAlpha", () => {
	it("keeps only the logo of a solid tile", () => {
		const mask = extract((x, y) => (isGlyph(x, y) ? WHITE : BLUE));

		expect(mask.bounds).toMatchObject({ left: 26, top: 24 });
		expect(mask.bounds).toMatchObject({ width: 12, height: 20 });
	});

	it("keeps only the logo of a bordered tile", () => {
		const mask = extract((x, y) => {
			if (Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y) < 4) return BLACK;
			return isGlyph(x, y) ? WHITE : BLUE;
		});

		expect(mask.bounds).toMatchObject({ left: 26, top: 24 });
		expect(mask.bounds).toMatchObject({ width: 12, height: 20 });
	});

	it("keeps only the logo of a disc whose rim blends into its tile", () => {
		const mask = extract((x, y) => {
			if (isGlyph(x, y)) return BLACK;
			const inside = 28 - Math.hypot(x - 31.5, y - 31.5);
			const share = Math.min(1, Math.max(0, inside));
			return BLUE.map((value, channel) =>
				Math.round(value + (WHITE[channel] - value) * share),
			);
		});

		expect(mask.bounds).toMatchObject({ left: 26, top: 24 });
		expect(mask.bounds).toMatchObject({ width: 12, height: 20 });
	});

	it("punches the symbol out of a shape that isn't a tile", () => {
		const mask = extract((x, y) => {
			if (!isTriangle(x, y)) return null;
			return isGlyph(x, y) && y >= 30 ? WHITE : BLUE;
		});

		expect(alphaAt(mask, 32, 38)).toBe(0);
		expect(alphaAt(mask, 32, 55)).toBe(255);
		expect(alphaAt(mask, 32, 10)).toBe(255);
	});

	it("keeps the silhouette of a multicolour transparent logo", () => {
		const mask = extract((x, y) => {
			if (!isTriangle(x, y)) return null;
			return y < 32 ? BLUE : YELLOW;
		});

		expect(alphaAt(mask, 32, 10)).toBe(255);
		expect(alphaAt(mask, 32, 55)).toBe(255);
	});

	it("fills an outlined shape whose outline has a gap", () => {
		const mask = extract((x, y) => {
			const radius = Math.hypot(x - 31.5, y - 31.5);
			if (radius > 31) return null;
			const angle = Math.atan2(y - 31.5, x - 31.5);
			const isOutline = radius > 27 && !(angle > 0.5 && angle < 1.1);
			return isOutline || isGlyph(x, y) ? NAVY : BLUE;
		});

		expect(alphaAt(mask, 32, 15)).toBeGreaterThan(200);
		expect(alphaAt(mask, 32, 34)).toBe(0);
		expect(alphaAt(mask, 32, 2)).toBe(0);
	});

	it("rejects a tile without a single fill", () => {
		expect(
			extract((x, y) => {
				if (isGlyph(x, y)) return WHITE;
				return y < SIZE / 2 ? BLUE : YELLOW;
			}),
		).toBeNull();
	});

	it("keeps a logo that runs off an opaque background", () => {
		const mask = extract((x) => (x >= 24 && x < 40 ? BLUE : WHITE));

		expect(mask.bounds).toMatchObject({ left: 24, width: 16, height: SIZE });
	});

	it("ignores colours when the image is already a mask", () => {
		const mask = extract((x, y) => (isGlyph(x, y) ? WHITE : BLUE), {
			alphaOnly: true,
		});

		expect(mask.bounds).toMatchObject({ width: SIZE, height: SIZE });
	});
});

function extract(colorAt, options) {
	const data = new Uint8ClampedArray(SIZE * SIZE * 4);
	for (let index = 0; index < SIZE * SIZE; index++) {
		const color = colorAt(index % SIZE, Math.floor(index / SIZE));
		if (color) data.set([...color, 255], index * 4);
	}
	return extractMaskAlpha({ data, width: SIZE, height: SIZE }, options);
}

function alphaAt(mask, x, y) {
	return mask.alpha[y * SIZE + x];
}
