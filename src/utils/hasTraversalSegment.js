/**
 * The native server serves file:// URLs through Uri.getPath(), which ends the
 * path at a literal "?" or "#" and percent-decodes it once more (a malformed
 * escape becomes U+FFFD). Dot segments are therefore checked in both forms,
 * splitting on those terminators as well as on path separators.
 * @param {string} path
 * @returns {boolean}
 */
export default function hasTraversalSegment(path) {
	const decodedPath = path.replace(/%([0-9a-f]{2})/gi, (match, hex) =>
		String.fromCharCode(Number.parseInt(hex, 16)),
	);
	return [path, decodedPath].some((value) =>
		value.split(/[/\\?#]/).includes(".."),
	);
}
