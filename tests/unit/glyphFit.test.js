// @vitest-environment happy-dom
import fitIcon from "utils/fitIcon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GLYPH = {
	text: "\ue900",
	style: "normal 400",
	family: "icon",
	transform: "none",
};
const LINE_METRICS = {
	width: 128,
	fontBoundingBoxAscent: 120,
	fontBoundingBoxDescent: 8,
};

let measureGlyph;
let fitGlyph;
let context;
let fontFaces;

beforeEach(async () => {
	vi.resetModules();
	fontFaces = [{}];
	context = createContext(LINE_METRICS);
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => context,
	);
	Object.defineProperty(document, "fonts", {
		configurable: true,
		value: { load: vi.fn(async () => fontFaces) },
	});
	({ default: measureGlyph, fitGlyph } = await import("sidebarApps/glyphFit"));
});

afterEach(() => {
	delete document.fonts;
	vi.restoreAllMocks();
});

describe("fitGlyph", () => {
	const bounds = { left: 80, top: 36, width: 64, height: 90, count: 2880 };

	it("scales by the visible part, not the em box", () => {
		const scale = Number(fitGlyph(bounds, 128)["--glyph-scale"]);

		expect(scale / 128).toBeCloseTo(fitIcon(64, 90), 4);
	});

	it("centres the visible part on its line", () => {
		expect(fitGlyph(bounds, 128)).toMatchObject({
			"--glyph-x": "0.125em",
			"--glyph-y": "0.367em",
		});
	});

	it("drops the plugin's own centring", () => {
		expect(fitGlyph(bounds, 128, "matrix(1, 0, 0, 1, -12, -12)")).toEqual(
			fitGlyph(bounds, 128, "none"),
		);
	});

	it("keeps a turned glyph centred and at the same size", () => {
		expect(fitGlyph(bounds, 128, "matrix(0, 2, -2, 0, 5, 5)")).toMatchObject({
			"--glyph-scale": fitGlyph(bounds, 128)["--glyph-scale"],
			"--glyph-x": "-0.367em",
			"--glyph-y": "0.125em",
			"--glyph-transform": "matrix(0, 1, -1, 0, 0, 0)",
		});
	});

	it("keeps a glyph flipped in 3D flipped", () => {
		const flip = "matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)";

		expect(fitGlyph(bounds, 128, flip)).toMatchObject({
			"--glyph-x": "-0.125em",
			"--glyph-transform": "matrix(-1, 0, 0, 1, 0, 0)",
		});
	});

	it("gives an upright glyph no transform, so it can be animated", () => {
		for (const transform of ["none", "matrix(2, 0, 0, 2, 5, 5)"]) {
			expect(fitGlyph(bounds, 128, transform)["--glyph-transform"]).toBe(
				"none",
			);
		}
	});

	it("ignores a transform that collapses the glyph", () => {
		expect(fitGlyph(bounds, 128, "matrix(0, 0, 0, 0, 0, 0)")).toEqual(
			fitGlyph(bounds, 128),
		);
	});
});

describe("measureGlyph", () => {
	it("puts the middle of the font's line at the middle of the canvas", async () => {
		await measureGlyph(GLYPH);

		expect(context.textBaseline).toBe("alphabetic");
		expect(context.fillText).toHaveBeenCalledWith("\ue900", 64, 128 + 56);
	});

	it("still centres the glyph when the WebView reports no line metrics", async () => {
		context = createContext({ width: 128 });
		const properties = await measureGlyph(GLYPH);

		expect(context.textBaseline).toBe("middle");
		expect(context.fillText).toHaveBeenCalledWith("\ue900", 64, 128);
		expect(Object.values(properties).join()).not.toContain("NaN");
	});

	it("measures a glyph once until its font is replaced", async () => {
		const first = await measureGlyph(GLYPH);
		expect(await measureGlyph(GLYPH)).toEqual(first);
		expect(context.getImageData).toHaveBeenCalledTimes(1);

		fontFaces = [{}];
		await measureGlyph(GLYPH);
		expect(context.getImageData).toHaveBeenCalledTimes(2);
	});

	it("measures again while the glyph's font isn't declared yet", async () => {
		fontFaces = [];
		await measureGlyph(GLYPH);
		await measureGlyph(GLYPH);

		expect(context.getImageData).toHaveBeenCalledTimes(2);
	});

	it("still measures when one of the fonts can't be loaded", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		document.fonts.load.mockRejectedValue(new Error("offline"));

		expect(await measureGlyph(GLYPH)).toHaveProperty("--glyph-scale");
	});
});

function createContext(metrics) {
	return {
		canvas: { width: 0, height: 0 },
		textBaseline: "alphabetic",
		measureText: () => metrics,
		fillText: vi.fn(),
		getImageData: vi.fn((left, top, width, height) => ({
			data: new Uint8ClampedArray(width * height * 4).fill(255),
		})),
	};
}
