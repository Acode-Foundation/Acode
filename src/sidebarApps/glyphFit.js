import fitIcon, { balanceOpacity } from "utils/fitIcon";
import { copyAlpha, findBounds } from "utils/iconMask/pixels";

const SAMPLE_SIZE = 128;
const MARGIN = SAMPLE_SIZE / 2;
const CANVAS_HEIGHT = SAMPLE_SIZE * 2;
const LINE_CENTRE = CANVAS_HEIGHT / 2;

/**@type {Map<string, Record<string, string> | null>} */
const measurements = new Map();
let context;

/**
 * Measures the visible part of a font glyph, without the padding around it. The
 * glyph's pixels are read because WebKit's `measureText` bounds include the gap
 * beside it.
 * @param {import("./iconSource").GlyphSource} glyph
 * @returns {Promise<Record<string, string> | null>} CSS properties that size and
 * centre the glyph, or null if it draws nothing
 */
export default async function measureGlyph({ text, style, family }) {
	const font = `${style} ${SAMPLE_SIZE}px ${family}`;
	const key = `${font}:${text}`;
	if (measurements.has(key)) return measurements.get(key);

	const fontFaces = await document.fonts.load(font, text);
	const properties = drawAndMeasure(font, text);
	// Without a font face, the plugin's font may not have been declared yet
	if (fontFaces.length) measurements.set(key, properties);
	return properties;
}

/**
 * Has to be called when fonts load, as they can change what a glyph looks like.
 */
export function forgetMeasurements() {
	measurements.clear();
}

/**
 * @param {string} font
 * @param {string} text
 * @returns {Record<string, string> | null}
 */
function drawAndMeasure(font, text) {
	context ??= document
		.createElement("canvas")
		.getContext("2d", { willReadFrequently: true });
	context.font = font;
	const {
		width: advance,
		fontBoundingBoxAscent: ascent,
		fontBoundingBoxDescent: descent,
	} = context.measureText(text);

	const { canvas } = context;
	canvas.width = Math.ceil(advance) + MARGIN * 2;
	canvas.height = CANVAS_HEIGHT;
	// Resizing the canvas resets its font
	context.font = font;
	if (ascent === undefined) {
		// WebViews before Chrome 87 don't report the font's line metrics
		context.textBaseline = "middle";
		context.fillText(text, MARGIN, LINE_CENTRE);
	} else {
		context.fillText(text, MARGIN, LINE_CENTRE + (ascent - descent) / 2);
	}

	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	const bounds = findBounds(copyAlpha(data), canvas.width);
	return bounds && fitGlyph(bounds, advance);
}

/**
 * @param {import("utils/iconMask/pixels").Bounds} bounds
 * @param {number} advance width of the glyph including the gaps beside it
 * @returns {Record<string, string>}
 */
export function fitGlyph(bounds, advance) {
	const { left, top, width, height } = bounds;
	const lineCentreX = MARGIN + advance / 2;

	return {
		"--icon-opacity": balanceOpacity(bounds),
		"--glyph-scale": (fitIcon(width, height) * SAMPLE_SIZE).toFixed(3),
		"--glyph-x": toEm(lineCentreX - (left + width / 2)),
		"--glyph-y": toEm(LINE_CENTRE - (top + height / 2)),
	};
}

/**
 * @param {number} pixels
 * @returns {string}
 */
function toEm(pixels) {
	return `${(pixels / SAMPLE_SIZE).toFixed(3)}em`;
}
