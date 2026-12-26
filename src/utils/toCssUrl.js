/**
 * Builds a CSS `url("...")`. Sources that are already quoted or CSS-escaped are
 * accepted too: that was the only way to pass some data URIs before `addIcon`
 * quoted them itself.
 * @param {string} src
 * @returns {string}
 */
export default function toCssUrl(src) {
	const url = String(src)
		.trim()
		.replace(/^(["'])(.*)\1$/s, "$2")
		.replace(/\\(["'()\s])/g, "$1");
	return `url("${url.replace(/["\\\n]/g, "\\$&")}")`;
}
