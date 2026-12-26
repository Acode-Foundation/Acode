import findPlate, { CONTRAST_LOW } from "./findPlate";
import {
	colorDistance,
	copyAlpha,
	countPixels,
	findBounds,
	SOLID_ALPHA,
	stretchAlpha,
	trimRim,
} from "./pixels";

const CONTRAST_HIGH = 110;
const PLATE_FILL_RATIO = 0.7;
const MIN_GLYPH_SHARE = 0.03;
const MIN_FRAME_SHARE = 0.25;
const NESTED_PLATE_SPAN = 0.7;
const MAX_NESTED_PLATES = 2;
const RIM_DEPTH = 3;

/**
 * Turns an icon's pixels into a single-channel mask.
 *
 * Icons drawn on a plate (an opaque square, a filled circle, a rounded
 * app tile) keep only what contrasts with the plate, so the logo inside
 * survives instead of becoming a filled blob. Other shapes in one colour get
 * the symbol drawn on them punched out. Everything else keeps its
 * transparency as the silhouette.
 * @param {ImageData} imageData
 * @param {object} [options]
 * @param {boolean} [options.alphaOnly] skip plate detection, for images that
 * are already masks and whose colours carry no meaning
 * @returns {{alpha: Uint8ClampedArray, width: number, height: number, bounds: import("./pixels").Bounds} | null}
 * null if the image is blank or would only leave a meaningless block
 */
export default function extractMaskAlpha(
	{ data, width, height },
	{ alphaOnly = false } = {},
) {
	const silhouette = copyAlpha(data);
	const shape = findBounds(silhouette, width);
	if (!shape) return null;

	const alpha = alphaOnly
		? silhouette
		: extractLogo(data, silhouette, width, shape);
	if (!alpha) return null;

	stretchAlpha(alpha);
	const bounds = findBounds(alpha, width);
	return bounds && { alpha, width, height, bounds };
}

/**
 * @param {Uint8ClampedArray} data
 * @param {Uint8ClampedArray} silhouette
 * @param {number} width
 * @param {import("./pixels").Bounds} shape
 * @returns {Uint8ClampedArray | null}
 */
function extractLogo(data, silhouette, width, shape) {
	const plateAt = findPlate(data, silhouette, width, shape);
	if (!isDense(shape)) {
		return (
			(plateAt && punchOut(data, silhouette, width, plateAt, shape)) ||
			silhouette
		);
	}
	if (!plateAt) return null;

	const minGlyphCount = shape.count * MIN_GLYPH_SHARE;
	let logo = cutOutPlate(data, silhouette, width, plateAt);
	stretchAlpha(logo);
	if (countPixels(logo) < minGlyphCount) return silhouette;

	for (let depth = 0; depth < MAX_NESTED_PLATES; depth++) {
		const nested = cutOutNestedPlate(data, logo, width, shape);
		if (!nested || countPixels(nested) < minGlyphCount) break;
		logo = nested;
	}
	return logo;
}

/**
 * A bordered tile leaves its whole inside after the border colour is cut out,
 * so the inside is treated as a plate of its own.
 * @param {Uint8ClampedArray} data
 * @param {Uint8ClampedArray} layer
 * @param {number} width
 * @param {import("./pixels").Bounds} shape
 * @returns {Uint8ClampedArray | null}
 */
function cutOutNestedPlate(data, layer, width, shape) {
	const bounds = findBounds(layer, width);
	if (
		!isDense(bounds) ||
		bounds.width < shape.width * NESTED_PLATE_SPAN ||
		bounds.height < shape.height * NESTED_PLATE_SPAN
	) {
		return null;
	}

	const inside = layer.slice();
	trimRim(inside, width, layer, RIM_DEPTH);
	const insideBounds = findBounds(inside, width);
	const plateAt = insideBounds && findPlate(data, inside, width, insideBounds);
	if (!plateAt) return null;

	const logo = cutOutPlate(data, inside, width, plateAt);
	stretchAlpha(logo);
	return logo;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {Uint8ClampedArray} silhouette
 * @param {number} width
 * @param {(x:number, y:number)=>number[]} plateAt
 * @param {import("./pixels").Bounds} shape
 * @returns {Uint8ClampedArray | null} null if there is no clear symbol, or if
 * too little of the shape would be left around it
 */
function punchOut(data, silhouette, width, plateAt, shape) {
	const symbol = cutOutPlate(data, silhouette, width, plateAt);
	trimRim(symbol, width, silhouette, RIM_DEPTH);
	if (countPixels(symbol, SOLID_ALPHA) < shape.count * MIN_GLYPH_SHARE) {
		return null;
	}

	const frame = silhouette.map((value, index) => value - symbol[index]);
	const isFrameLegible = countPixels(frame) >= shape.count * MIN_FRAME_SHARE;
	return isFrameLegible ? frame : null;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {Uint8ClampedArray} layer
 * @param {number} width
 * @param {(x:number, y:number)=>number[]} plateAt
 * @returns {Uint8ClampedArray}
 */
function cutOutPlate(data, layer, width, plateAt) {
	return layer.map((value, index) => {
		if (!value) return 0;
		const x = index % width;
		const distance = colorDistance(
			data,
			index,
			plateAt(x, (index - x) / width),
		);
		const contrast = (distance - CONTRAST_LOW) / (CONTRAST_HIGH - CONTRAST_LOW);
		return value * Math.min(1, Math.max(0, contrast));
	});
}

/**
 * @param {import("./pixels").Bounds} bounds
 * @returns {boolean}
 */
function isDense(bounds) {
	return bounds.count >= bounds.width * bounds.height * PLATE_FILL_RATIO;
}
