import fitPlate from "./fitPlate";
import { colorDistance, SOLID_ALPHA } from "./pixels";

export const CONTRAST_LOW = 28;
const PLATE_EDGE_SHARE = 0.85;
const OPAQUE_FILL_RATIO = 0.95;
const OPAQUE_EDGE_SHARE = 0.6;

/**
 * Finds the fill of the plate an icon is drawn on, if it has one, from the
 * outermost solid pixel of every row and column. Anti-aliased edge pixels are
 * skipped: their un-premultiplied colour is too noisy to trust.
 * @param {Uint8ClampedArray} data
 * @param {Uint8ClampedArray} alpha
 * @param {number} width
 * @param {import("./pixels").Bounds} bounds
 * @returns {((x:number, y:number)=>number[]) | null}
 */
export default function findPlate(data, alpha, width, bounds) {
	const edgePixels = collectEdgePixels(alpha, width, bounds);
	if (!edgePixels.length) return null;

	const fittedPlateAt = fitPlate(data, width, edgePixels);
	if (matchShare(data, width, edgePixels, fittedPlateAt) >= PLATE_EDGE_SHARE) {
		return fittedPlateAt;
	}

	// A logo on an opaque background may run off its edges
	const isOpaque =
		bounds.count >= bounds.width * bounds.height * OPAQUE_FILL_RATIO;
	if (!isOpaque) return null;

	const background = medianColor(data, edgePixels);
	const share = matchShare(data, width, edgePixels, () => background);
	return share >= OPAQUE_EDGE_SHARE ? () => background : null;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {number[]} pixels pixel indexes
 * @param {(x:number, y:number)=>number[]} plateAt
 * @returns {number} share of the pixels that have the plate's colour
 */
function matchShare(data, width, pixels, plateAt) {
	const matching = pixels.filter((index) => {
		const x = index % width;
		const plate = plateAt(x, (index - x) / width);
		return colorDistance(data, index, plate) <= CONTRAST_LOW;
	});
	return matching.length / pixels.length;
}

/**
 * @param {Uint8ClampedArray} data
 * @param {number[]} pixels pixel indexes
 * @returns {number[]}
 */
function medianColor(data, pixels) {
	return [0, 1, 2].map((channel) => {
		const values = pixels.map((index) => data[index * 4 + channel]);
		values.sort((a, b) => a - b);
		return values[values.length >> 1];
	});
}

/**
 * @param {Uint8ClampedArray} alpha
 * @param {number} width
 * @param {import("./pixels").Bounds} bounds
 * @returns {number[]} pixel indexes
 */
function collectEdgePixels(alpha, width, bounds) {
	const pixels = [];
	const right = bounds.left + bounds.width - 1;
	const bottom = bounds.top + bounds.height - 1;
	const pushFirstSolid = (start, end, step, toIndex) => {
		for (let position = start; position !== end + step; position += step) {
			const index = toIndex(position);
			if (alpha[index] >= SOLID_ALPHA) {
				pixels.push(index);
				return;
			}
		}
	};

	for (let y = bounds.top; y <= bottom; y++) {
		pushFirstSolid(bounds.left, right, 1, (x) => y * width + x);
		pushFirstSolid(right, bounds.left, -1, (x) => y * width + x);
	}
	for (let x = bounds.left; x <= right; x++) {
		pushFirstSolid(bounds.top, bottom, 1, (y) => y * width + x);
		pushFirstSolid(bottom, bounds.top, -1, (y) => y * width + x);
	}

	return pixels;
}
