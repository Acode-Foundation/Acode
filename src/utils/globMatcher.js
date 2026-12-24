import picomatch from "picomatch/posix";

const matchers = new Map();

/**
 * Compile a glob once and reuse it: compiling costs far more than matching.
 *
 * @param {string} pattern
 * @param {boolean} [matchBase]
 * @returns {(path: string) => boolean}
 */
export default function globMatcher(pattern, matchBase = true) {
	const key = `${matchBase}:${pattern}`;
	let matcher = matchers.get(key);
	if (!matcher) {
		matcher = picomatch(pattern, { matchBase });
		matchers.set(key, matcher);
	}
	return matcher;
}
