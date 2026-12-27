const SQUARE_SIDE = 0.8;
const IDLE_OPACITY = 0.55;
const TYPICAL_COVERAGE = 0.5;
const MIN_OPACITY = 0.5;
const MAX_OPACITY = 0.8;

/**
 * Gives every icon the same visible area, whatever its shape, so a wide or tall
 * icon doesn't look smaller than a square one. Very long shapes stop at the
 * edge of the icon box.
 * @param {number} width width of the visible part, in any unit
 * @param {number} height height of the visible part, in the same unit
 * @returns {number} scale that turns that unit into a share of the icon box
 */
export default function fitIcon(width, height) {
	return Math.min(
		SQUARE_SIDE / Math.sqrt(width * height),
		1 / Math.max(width, height),
	);
}

/**
 * Evens out how strong idle icons look: thin outlines are drawn brighter than
 * solid shapes. The square root corrects only part of the difference, so solid
 * icons don't fade away.
 * @param {import("./iconMask/pixels").Bounds} bounds
 * @returns {string} CSS opacity
 */
export function balanceOpacity({ width, height, count }) {
	const coverage = count / (width * height);
	const opacity = IDLE_OPACITY * Math.sqrt(TYPICAL_COVERAGE / coverage);
	return Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, opacity)).toFixed(2);
}
