import globMatcher from "utils/globMatcher";
import { expect, it } from "vitest";

it("reuses compiled patterns without keeping them forever", () => {
	const matches = globMatcher("*.js");
	expect(matches("src/a.js")).toBe(true);
	expect(globMatcher("*.js")).toBe(matches);
	expect(globMatcher("*.js", false)("src/a.js")).toBe(false);

	for (let index = 0; index < 500; index++) globMatcher(`*.${index}`);
	expect(globMatcher("*.js")).not.toBe(matches);
	expect(globMatcher("*.js")("src/a.js")).toBe(true);
});
