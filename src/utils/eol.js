/**
 * Saved with each tab. Increase it when `detectEol` returns something else for the same text.
 */
export const EOL_VERSION = 2;

/**
 * @param {string} text
 * @param {'windows'|'unix'} [fallback] Returned for text without line breaks
 * @returns {'windows'|'unix'}
 */
export function detectEol(text, fallback = "unix") {
	const content = String(text ?? "");
	if (!/[\r\n]/.test(content)) return fallback;
	let windowsLines = 0;
	let unixLines = 0;
	let index = content.indexOf("\n");
	while (index !== -1) {
		if (content[index - 1] === "\r") windowsLines++;
		else unixLines++;
		index = content.indexOf("\n", index + 1);
	}
	return windowsLines > unixLines ? "windows" : "unix";
}

export function normalizeEol(value) {
	return value === "windows" ? "windows" : "unix";
}

export function getEolSeparator(value) {
	return normalizeEol(value) === "windows" ? "\r\n" : "\n";
}
