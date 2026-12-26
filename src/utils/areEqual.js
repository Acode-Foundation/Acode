/**
 * Compares two JSON values, ignoring the order of object keys.
 * @param {any} first
 * @param {any} second
 * @returns {boolean}
 */
export default function areEqual(first, second) {
	if (first === second) return true;
	if (first == null || second == null) return false;
	if (typeof first !== "object" || typeof second !== "object") return false;
	if (first.constructor !== second.constructor) return false;

	const keys = Object.keys(first);
	if (keys.length !== Object.keys(second).length) return false;
	return keys.every(
		(key) => key in second && areEqual(first[key], second[key]),
	);
}
