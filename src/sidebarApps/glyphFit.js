import fitIcon, { balanceOpacity } from "utils/fitIcon";
import { copyAlpha, findBounds } from "utils/iconMask/pixels";

const SAMPLE_SIZE = 128;
const MARGIN = SAMPLE_SIZE / 2;
const CANVAS_HEIGHT = SAMPLE_SIZE * 2;
const BASELINE = MARGIN + SAMPLE_SIZE;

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
	await document.fonts.load(font, text);

	context ??= document
		.createElement("canvas")
		.getContext("2d", { willReadFrequently: true });
	context.font = font;
	const metrics = context.measureText(text);

	const { canvas } = context;
	canvas.width = Math.ceil(metrics.width) + MARGIN * 2;
	canvas.height = CANVAS_HEIGHT;
	// Resizing the canvas resets its font
	context.font = font;
	context.fillText(text, MARGIN, BASELINE);

	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	const bounds = findBounds(copyAlpha(data), canvas.width);
	return bounds && fitGlyph(bounds, metrics);
}

/**
 * @param {import("utils/iconMask/pixels").Bounds} bounds
 * @param {TextMetrics} metrics
 * @returns {Record<string, string>}
 */
export function fitGlyph(bounds, metrics) {
	const { left, top, width, height } = bounds;
	const {
		width: advance,
		fontBoundingBoxAscent: ascent,
		fontBoundingBoxDescent: descent,
	} = metrics;
	const lineCentreX = MARGIN + advance / 2;
	const lineCentreY = BASELINE - (ascent - descent) / 2;

	return {
		"--icon-opacity": balanceOpacity(bounds),
		"--glyph-scale": (fitIcon(width, height) * SAMPLE_SIZE).toFixed(3),
		"--glyph-x": toEm(lineCentreX - (left + width / 2)),
		"--glyph-y": toEm(lineCentreY - (top + height / 2)),
	};
}

/**
 * @param {number} pixels
 * @returns {string}
 */
function toEm(pixels) {
	return `${(pixels / SAMPLE_SIZE).toFixed(3)}em`;
}
