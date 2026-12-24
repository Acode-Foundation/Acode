export default { fromArrayBuffer, toArrayBuffer };

// Native base64 conversions where the WebView has them (Chrome 140 and
// later); the loops below otherwise. Every binary payload crossing the
// bridge (a file's bytes, for one) goes through these.
type Base64Uint8Array = Uint8Array & { toBase64?: () => string };
const nativeFromBase64 = (
	Uint8Array as unknown as { fromBase64?: (encoded: string) => Uint8Array }
).fromBase64;

export function fromArrayBuffer(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer) as Base64Uint8Array;
	if (typeof bytes.toBase64 === "function") return bytes.toBase64();
	const chunks: string[] = [];
	for (let offset = 0; offset < bytes.length; offset += 32768) {
		chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
	}
	return btoa(chunks.join(""));
}

export function toArrayBuffer(encoded: string): ArrayBuffer {
	if (typeof nativeFromBase64 === "function") {
		return nativeFromBase64.call(Uint8Array, encoded).buffer as ArrayBuffer;
	}
	// A plain loop: Uint8Array.from with a mapping callback goes through the
	// string's iterator and a call per byte, ~25x slower (~200ms for a 600 KB
	// file on a phone at 4x CPU, against ~9ms).
	const decoded = atob(encoded);
	const bytes = new Uint8Array(decoded.length);
	for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
	return bytes.buffer;
}
