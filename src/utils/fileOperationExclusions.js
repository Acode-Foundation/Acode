import globMatcher from "utils/globMatcher";
import Url from "utils/Url";

/**
 * Test whether a file-system URL matches one of the configured exclusion globs.
 * Both the URL path and a directory-style version are checked so recursive
 * glob patterns also match the excluded directory itself.
 *
 * @param {string} url
 * @param {string[]} patterns
 * @returns {boolean}
 */
export function isExcludedFileOperationPath(url, patterns = []) {
	if (!url || !Array.isArray(patterns) || !patterns.length) return false;

	const parsedUrl = Url.parse(url).url;
	const pathname = Url.unescapeName(
		parsedUrl,
		Url.pathname(parsedUrl) || parsedUrl,
	);
	const normalizedPath = pathname.replaceAll("\\", "/").replace(/\/+$/, "");
	const relativePath = normalizedPath.replace(/^\/+/, "");
	const candidates = [
		normalizedPath,
		`${normalizedPath}/`,
		relativePath,
		`${relativePath}/`,
	];

	return patterns.some((pattern) => {
		if (typeof pattern !== "string" || !pattern.trim()) return false;

		try {
			const matches = globMatcher(
				pattern.trim(),
				!pattern.includes("/") && !pattern.includes("\\"),
			);
			return candidates.some((candidate) => matches(candidate));
		} catch (error) {
			console.warn(`Invalid file exclusion pattern: ${pattern}`, error);
			return false;
		}
	});
}
