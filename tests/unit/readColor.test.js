import Hex from "utils/color/hex";
import Hsl from "utils/color/hsl";
import Rgb from "utils/color/rgb";
import { describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

describe("reading a color", () => {
	it("works when the device can't read pixels back", () => {
		const { Color } = loadColor(() => {
			throw new DOMException(
				"The object is in an invalid state.",
				"InvalidStateError",
			);
		});

		expect(Color("#3399ff").rgb).toEqual(new Rgb(51, 153, 255));
		expect(Color("rgba(255, 0, 0, 0.5)").rgb).toEqual(new Rgb(255, 0, 0, 0.5));
	});

	it("drops the channels of fully transparent colors", () => {
		const { Color } = loadColor(vi.fn());

		expect(Color("rgba(255, 255, 255, 0)").hex.toString()).toBe("#00000000");
	});

	it("paints colors from other color spaces to convert them", () => {
		const { Color, context } = loadColor(() => ({ data: [10, 20, 30, 51] }));

		expect(Color("color(display-p3 1 0 0)").rgb).toEqual(
			new Rgb(10, 20, 30, 0.2),
		);
		expect(context.fillRect).toHaveBeenCalledOnce();
	});
});

function loadColor(getImageData) {
	const context = {
		canvas: { width: 1, height: 1 },
		clearRect: vi.fn(),
		fillRect: vi.fn(),
		getImageData,
	};
	const { default: Color } = loadSourceModule(
		"src/utils/color/index.js",
		{ "./hex": Hex, "./hsl": Hsl, "./rgb": Rgb },
		{ tag: () => ({ getContext: () => context }) },
	);
	return { Color, context };
}
