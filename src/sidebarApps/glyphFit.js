import fitIcon, { balanceOpacity } from "utils/fitIcon";
import { copyAlpha, findBounds } from "utils/iconMask/pixels";

const SAMPLE_SIZE = 128;
const MARGIN = SAMPLE_SIZE / 2;
const CANVAS_HEIGHT = SAMPLE_SIZE * 2;
const LINE_CENTRE = CANVAS_HEIGHT / 2;
const UPRIGHT = [1, 0, 0, 1];

/**@type {Map<string, {fontFaces: FontFace[], properties: Record<string, string> | null}>} */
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
export default async function measureGlyph({ text, style, family, transform }) {
	const font = `${style} ${SAMPLE_SIZE}px ${family}`;
	const key = `${font}:${transform}:${text}`;
	const fontFaces = await loadFontFaces(font, text);
	const known = measurements.get(key);
	if (known && isSameFont(known.fontFaces, fontFaces)) return known.properties;

	const properties = drawAndMeasure(font, text, transform);
	measurements.set(key, { fontFaces, properties });
	return properties;
}

/**
 * @param {string} font
 * @param {string} text
 * @returns {Promise<FontFace[]>} empty if any of the fonts is unavailable
 */
async function loadFontFaces(font, text) {
	try {
		return await document.fonts.load(font, text);
	} catch (error) {
		console.error("Unable to load sidebar icon font:", font, error);
		// Chrome gives up on the first broken font while others may still be loading
		await document.fonts.ready;
		return [];
	}
}

/**
 * A plugin update can bring a new font under the same name. Without a font face,
 * the plugin's font may not have been declared yet, so nothing is known.
 * @param {FontFace[]} known
 * @param {FontFace[]} current
 * @returns {boolean}
 */
function isSameFont(known, current) {
	return (
		current.length > 0 &&
		known.length === current.length &&
		known.every((fontFace, index) => fontFace === current[index])
	);
}

/**
 * @param {string} font
 * @param {string} text
 * @param {string} transform
 * @returns {Record<string, string> | null}
 */
function drawAndMeasure(font, text, transform) {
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
	return bounds && fitGlyph(bounds, advance, transform);
}

/**
 * @param {import("utils/iconMask/pixels").Bounds} bounds
 * @param {number} advance width of the glyph including the gaps beside it
 * @param {string} [transform] computed CSS transform of the glyph
 * @returns {Record<string, string>}
 */
export function fitGlyph(bounds, advance, transform) {
	const { left, top, width, height } = bounds;
	const offsetX = left + width / 2 - (MARGIN + advance / 2);
	const offsetY = top + height / 2 - LINE_CENTRE;
	const orientation = readOrientation(transform);
	const [a, b, c, d] = orientation;

	return {
		"--icon-opacity": balanceOpacity(bounds),
		"--glyph-scale": (fitIcon(width, height) * SAMPLE_SIZE).toFixed(3),
		"--glyph-x": toEm(-(a * offsetX + c * offsetY)),
		"--glyph-y": toEm(-(b * offsetX + d * offsetY)),
		"--glyph-transform": toTransform(orientation),
	};
}

/**
 * Keeps how a plugin turns or flips its glyph, but not how it moves or scales it.
 * @param {string} [transform] computed CSS transform
 * @returns {number[]} first four values of a CSS `matrix()`
 */
function readOrientation(transform = "none") {
	const [name, values = ""] = transform.split("(");
	const matrix = values.split(",").map(Number.parseFloat);
	const [a, b, c, d] =
		name === "matrix3d" ? [matrix[0], matrix[1], matrix[4], matrix[5]] : matrix;
	const scale = Math.sqrt(Math.abs(a * d - b * c));
	if (!scale) return UPRIGHT;
	return [a, b, c, d].map((value) => Number((value / scale).toFixed(4)));
}

/**
 * An upright glyph gets `none`, because an animation that only declares its end,
 * such as `to { transform: rotate(360deg) }`, stands still if it starts at a matrix.
 * @param {number[]} orientation first four values of a CSS `matrix()`
 * @returns {string}
 */
function toTransform(orientation) {
	const isUpright = orientation.every(
		(value, index) => value === UPRIGHT[index],
	);
	return isUpright ? "none" : `matrix(${orientation.join(", ")}, 0, 0)`;
}

/**
 * @param {number} pixels
 * @returns {string}
 */
function toEm(pixels) {
	return `${(pixels / SAMPLE_SIZE).toFixed(3)}em`;
}
