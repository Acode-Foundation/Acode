import toCssUrl from "utils/toCssUrl";
import { describe, expect, it } from "vitest";

describe("toCssUrl", () => {
	it("quotes sources with parentheses", () => {
		expect(toCssUrl("data:image/svg+xml,fill='url(#a)'")).toBe(
			`url("data:image/svg+xml,fill='url(#a)'")`,
		);
	});

	it.each([
		`'icon.png'`,
		`"icon.png"`,
		"icon.png",
		" icon.png ",
	])("accepts %s", (src) => {
		expect(toCssUrl(src)).toBe('url("icon.png")');
	});

	it("accepts CSS-escaped sources", () => {
		expect(toCssUrl("icon\\(1\\).png")).toBe('url("icon(1).png")');
	});

	it("escapes inner double quotes", () => {
		expect(toCssUrl('data:,<svg width="1">')).toBe(
			'url("data:,<svg width=\\"1\\">")',
		);
	});
});
