import picomatch from "picomatch/posix";

const MAX_MATCHERS = 500;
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
		if (matchers.size >= MAX_MATCHERS) matchers.clear();
		matchers.set(key, matcher);
	}
	return matcher;
}
