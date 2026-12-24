import { afterEach, describe, expect, it, vi } from "vitest";

const sizes = [0, 1, 2, 3, 4, 255, 256, 32767, 32768, 32769, 100_001];

function bytesOf(size: number): Uint8Array {
	const bytes = new Uint8Array(size);
	for (let i = 0; i < size; i++) bytes[i] = (i * 31 + 7) & 255;
	return bytes;
}

async function load(native: boolean) {
	vi.resetModules();
	const statics = Uint8Array as unknown as Record<string, unknown>;
	const proto = Uint8Array.prototype as unknown as Record<string, unknown>;
	if (native) {
		statics.fromBase64 = (encoded: string) =>
			new Uint8Array(Buffer.from(encoded, "base64"));
		proto.toBase64 = function (this: Uint8Array) {
			return Buffer.from(this).toString("base64");
		};
	}
	return import("../../src/native/base64");
}

afterEach(() => {
	delete (Uint8Array as unknown as Record<string, unknown>).fromBase64;
	delete (Uint8Array.prototype as unknown as Record<string, unknown>).toBase64;
});

describe("bridge base64", () => {
	for (const native of [false, true]) {
		it(`round-trips every byte value ${native ? "with" : "without"} native base64`, async () => {
			const { fromArrayBuffer, toArrayBuffer } = await load(native);
			for (const size of sizes) {
				const bytes = bytesOf(size);
				const encoded = fromArrayBuffer(bytes.buffer);
				expect(encoded).toBe(Buffer.from(bytes).toString("base64"));
				expect(new Uint8Array(toArrayBuffer(encoded))).toEqual(bytes);
			}
		});
	}
});
