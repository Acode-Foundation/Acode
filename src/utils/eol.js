/**
 * Saved with each tab. Increase it when `detectEol` returns something else for the same text.
 */
export const EOL_VERSION = 2;

export function detectEol(text) {
	const content = String(text ?? "");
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
