export const VISIBLE_ALPHA = 24;
export const SOLID_ALPHA = 160;
const MIN_PEAK_ALPHA = 8;

/**
 * @typedef {object} Bounds
 * @property {number} left
 * @property {number} top
 * @property {number} width
 * @property {number} height
 * @property {number} count visible pixels inside the bounds
 */

/**
 * @param {Uint8ClampedArray} alpha
 * @param {number} width
 * @returns {Bounds | null}
 */
export function findBounds(alpha, width) {
	let left = width;
	let top = alpha.length / width;
	let right = -1;
	let bottom = -1;
	let count = 0;

	for (let index = 0; index < alpha.length; index++) {
		if (alpha[index] < VISIBLE_ALPHA) continue;
		const x = index % width;
		const y = (index - x) / width;
		count++;
		if (x < left) left = x;
		if (x > right) right = x;
		if (y < top) top = y;
		if (y > bottom) bottom = y;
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
 * @param {Uint8ClampedArray} data
 * @returns {Uint8ClampedArray}
 */
export function copyAlpha(data) {
	const alpha = new Uint8ClampedArray(data.length / 4);
	for (let index = 0; index < alpha.length; index++) {
		alpha[index] = data[index * 4 + 3];
	}
	return alpha;
}

/**
 * @param {Uint8ClampedArray} alpha
 * @param {number} [threshold]
 * @returns {number}
 */
export function countPixels(alpha, threshold = VISIBLE_ALPHA) {
	let count = 0;
	for (const value of alpha) {
		if (value >= threshold) count++;
	}
	return count;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} index pixel index
 * @param {number[]} rgb
 * @returns {number}
 */
export function colorDistance(data, index, rgb) {
	const offset = index * 4;
	return Math.hypot(
		data[offset] - rgb[0],
		data[offset + 1] - rgb[1],
		data[offset + 2] - rgb[2],
	);
}

/**
 * Scales a faint mask (a low-contrast logo on its plate) up to full strength.
 * @param {Uint8ClampedArray} alpha
 */
export function stretchAlpha(alpha) {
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

/**
 * Clears the outermost pixels of a shape, where its anti-aliased rim mixes in
 * the colour of whatever surrounded it.
 * @param {Uint8ClampedArray} alpha
 * @param {number} width
 * @param {Uint8ClampedArray} shape
 * @param {number} depth
 */
export function trimRim(alpha, width, shape, depth) {
	const height = alpha.length / width;
	const isOutside = (x, y) =>
		x < 0 ||
		y < 0 ||
		x >= width ||
		y >= height ||
		shape[y * width + x] < SOLID_ALPHA;

	for (let index = 0; index < alpha.length; index++) {
		if (!alpha[index]) continue;
		const x = index % width;
		const y = (index - x) / width;
		if (
			isOutside(x - depth, y) ||
			isOutside(x + depth, y) ||
			isOutside(x, y - depth) ||
			isOutside(x, y + depth)
		) {
			alpha[index] = 0;
		}
	}
}
