import shrink from "utils/iconMask/shrink";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const RED = [200, 0, 0, 255];
const BLUE = [0, 0, 100, 255];
const CLEAR = [0, 0, 0, 0];

beforeAll(() => {
	vi.stubGlobal(
		"ImageData",
		class {
			constructor(width, height) {
				this.width = width;
				this.height = height;
				this.data = new Uint8ClampedArray(width * height * 4);
			}
		},
	);
});

afterAll(() => {
	vi.unstubAllGlobals();
});

describe("shrink", () => {
	it("averages each block of pixels into one", () => {
		const { data, width, height } = shrink(
			createImage([
				[RED, RED, BLUE, BLUE],
				[BLUE, BLUE, BLUE, BLUE],
			]),
			2,
		);

		expect([width, height]).toEqual([2, 1]);
		expect([...data]).toEqual([100, 0, 50, 255, ...BLUE]);
	});

	it("keeps the colour of a half transparent edge", () => {
		const { data } = shrink(
			createImage([
				[RED, CLEAR],
				[RED, CLEAR],
			]),
			2,
		);

		expect([...data]).toEqual([200, 0, 0, 128]);
	});

	it("leaves empty blocks transparent", () => {
		const { data } = shrink(
			createImage([
				[CLEAR, CLEAR],
				[CLEAR, CLEAR],
			]),
			2,
		);

		expect([...data]).toEqual(CLEAR);
	});
});

function createImage(rows) {
	return {
		data: Uint8ClampedArray.from(rows.flat(2)),
		width: rows[0].length,
		height: rows.length,
	};
}
