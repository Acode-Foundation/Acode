import { detectEol } from "utils/eol";
import { expect, it } from "vitest";

it.each([
	["no text", undefined, "unix"],
	["a single line", "a", "unix"],
	["LF lines", "a\nb\n", "unix"],
	["CRLF lines", "a\r\nm\r\nm\r\nn", "windows"],
	["one CRLF among LF lines", "a\nb\r\nc\nd\n", "unix"],
	["one LF among CRLF lines", "a\r\nb\nc\r\nd\r\n", "windows"],
	["as many CRLF as LF lines", "a\r\nb\n", "unix"],
	["a stray CR among LF lines", "a\nx\ry\n", "unix"],
	["a stray CR among CRLF lines", "a\r\nx\ry\r\n", "windows"],
	["only CR lines", "a\rb\r", "unix"],
	["a leading LF", "\na", "unix"],
])("detects the line ending of %s", (_description, text, expected) => {
	expect(detectEol(text)).toBe(expected);
});

it("uses the fallback only for text without line breaks", () => {
	expect(detectEol("a", "windows")).toBe("windows");
	expect(detectEol("", "windows")).toBe("windows");
	expect(detectEol("a\n", "windows")).toBe("unix");
	expect(detectEol("a\rb", "windows")).toBe("unix");
});
