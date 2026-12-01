export function detectEol(text) {
	return String(text ?? "").includes("\r") ? "windows" : "unix";
}

export function normalizeEol(value) {
	return value === "windows" ? "windows" : "unix";
}

export function getEolSeparator(value) {
	return normalizeEol(value) === "windows" ? "\r\n" : "\n";
}
