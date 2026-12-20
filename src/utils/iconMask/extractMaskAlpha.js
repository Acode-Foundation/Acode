import fitPlate from "./fitPlate";

const VISIBLE_ALPHA = 24;
const SOLID_ALPHA = 160;
const PLATE_FILL_RATIO = 0.7;
const OPAQUE_FILL_RATIO = 0.95;
const PLATE_EDGE_SHARE = 0.85;
const MIN_GLYPH_SHARE = 0.03;
const MIN_PEAK_ALPHA = 8;
const CONTRAST_LOW = 28;
const CONTRAST_HIGH = 110;

/**
 * Turns an icon's pixels into a single-channel mask.
 *
 * Icons drawn on a plate (an opaque square, a filled circle, a rounded
 * app tile) keep only what contrasts with the plate, so the logo inside
 * survives instead of becoming a filled blob. Everything else keeps its
 * transparency as the silhouette.
 * @param {ImageData} imageData
 * @param {object} [options]
 * @param {boolean} [options.alphaOnly] skip plate detection, for images that
 * are already masks and whose colours carry no meaning
 * @returns {{alpha: Uint8ClampedArray, width: number, height: number, bounds: Bounds} | null}
 */
export default function extractMaskAlpha(
	{ data, width, height },
	{ alphaOnly = false } = {},
) {
	const shape = findBounds(
		width,
		height,
		(index) => data[index * 4 + 3] >= VISIBLE_ALPHA,
	);
	if (!shape) return null;

	const plateAt = alphaOnly ? null : findPlate(data, width, shape);
	let alpha = plateAt ? cutOutPlate(data, width, plateAt) : null;
	if (alpha) stretchAlpha(alpha);
	if (!alpha || countVisible(alpha) < shape.count * MIN_GLYPH_SHARE) {
		alpha = copyAlpha(data);
		stretchAlpha(alpha);
	}

	const bounds = findBounds(
		width,
		height,
		(index) => alpha[index] >= VISIBLE_ALPHA,
	);
	if (!bounds) return null;

	return { alpha, width, height, bounds };
}

/**
 * @typedef {object} Bounds
 * @property {number} left
 * @property {number} top
 * @property {number} width
 * @property {number} height
 * @property {number} count visible pixels inside the bounds
 */

/**
 * @param {number} width
 * @param {number} height
 * @param {(index:number)=>boolean} isVisible
 * @returns {Bounds | null}
 */
function findBounds(width, height, isVisible) {
	let left = width;
	let top = height;
	let right = -1;
	let bottom = -1;
	let count = 0;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!isVisible(y * width + x)) continue;
			count++;
			if (x < left) left = x;
			if (x > right) right = x;
			if (y < top) top = y;
			if (y > bottom) bottom = y;
		}
	}

	if (!count) return null;
	return {
		left,
		top,
		width: right - left + 1,
		height: bottom - top + 1,
		count,
	};
}

/**
 * Finds the fill of the plate an icon is drawn on, if it has one, from the
 * outermost solid pixel of every row and column. Anti-aliased edge pixels are
 * skipped: their un-premultiplied colour is too noisy to trust.
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {Bounds} shape
 * @returns {((x:number, y:number)=>number[]) | null}
 */
function findPlate(data, width, shape) {
	const fillRatio = shape.count / (shape.width * shape.height);
	if (fillRatio < PLATE_FILL_RATIO) return null;

	const edgePixels = collectEdgePixels(data, width, shape);
	if (!edgePixels.length) return null;

	const plateAt = fitPlate(data, width, edgePixels);
	const matching = edgePixels.filter(
		(index) =>
			colorDistance(
				data,
				index,
				plateAt(index % width, Math.floor(index / width)),
			) <= CONTRAST_LOW,
	);

	const isUniform = matching.length >= edgePixels.length * PLATE_EDGE_SHARE;
	if (isUniform || fillRatio >= OPAQUE_FILL_RATIO) return plateAt;
	return null;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {Bounds} shape
 * @returns {number[]} pixel indexes
 */
function collectEdgePixels(data, width, shape) {
	const pixels = [];
	const right = shape.left + shape.width - 1;
	const bottom = shape.top + shape.height - 1;
	const isSolid = (x, y) => data[(y * width + x) * 4 + 3] >= SOLID_ALPHA;
	const pushFirstSolid = (start, end, step, toIndex) => {
		for (let position = start; position !== end + step; position += step) {
			const [x, y] = toIndex(position);
			if (isSolid(x, y)) {
				pixels.push(y * width + x);
				return;
			}
		}
	};

	for (let y = shape.top; y <= bottom; y++) {
		pushFirstSolid(shape.left, right, 1, (x) => [x, y]);
		pushFirstSolid(right, shape.left, -1, (x) => [x, y]);
	}
	for (let x = shape.left; x <= right; x++) {
		pushFirstSolid(shape.top, bottom, 1, (y) => [x, y]);
		pushFirstSolid(bottom, shape.top, -1, (y) => [x, y]);
	}

	return pixels;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {(x:number, y:number)=>number[]} plateAt
 * @returns {Uint8ClampedArray}
 */
function cutOutPlate(data, width, plateAt) {
	const alpha = new Uint8ClampedArray(data.length / 4);
	const range = CONTRAST_HIGH - CONTRAST_LOW;

	for (let index = 0; index < alpha.length; index++) {
		const offset = index * 4;
		const x = index % width;
		const distance = colorDistance(
			data,
			index,
			plateAt(x, (index - x) / width),
		);
		const contrast = Math.min(
			1,
			Math.max(0, (distance - CONTRAST_LOW) / range),
		);
		alpha[index] = data[offset + 3] * contrast;
	}

	return alpha;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} index pixel index
 * @param {number[]} rgb
 * @returns {number}
 */
function colorDistance(data, index, rgb) {
	const offset = index * 4;
	return Math.hypot(
		data[offset] - rgb[0],
		data[offset + 1] - rgb[1],
		data[offset + 2] - rgb[2],
	);
}

/**
 * @param {Uint8ClampedArray} data
 * @returns {Uint8ClampedArray}
 */
function copyAlpha(data) {
	const alpha = new Uint8ClampedArray(data.length / 4);
	for (let index = 0; index < alpha.length; index++) {
		alpha[index] = data[index * 4 + 3];
	}
	return alpha;
}

/**
 * @param {Uint8ClampedArray} alpha
 * @returns {number}
 */
function countVisible(alpha) {
	let count = 0;
	for (const value of alpha) {
		if (value >= VISIBLE_ALPHA) count++;
	}
	return count;
}

/**
 * Scales a faint mask (a low-contrast logo on its plate) up to full strength.
 * @param {Uint8ClampedArray} alpha
 */
function stretchAlpha(alpha) {
	let max = 0;
	for (const value of alpha) {
		if (value > max) max = value;
	}
	if (max < MIN_PEAK_ALPHA || max === 255) return;

	const scale = 255 / max;
	for (let index = 0; index < alpha.length; index++) {
		alpha[index] *= scale;
	}
}
