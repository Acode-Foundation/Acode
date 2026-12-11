import { expect, it } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

const { default: hasTraversalSegment } = loadSourceModule(
	"src/utils/hasTraversalSegment.js",
	{},
);

it.each([
	"index.html",
	"100%.html",
	"50% off/index.html",
	"%E2%9C%93.html",
	"a/b..c/d.js",
])("allows preview path %s", (path) => {
	expect(hasTraversalSegment(path)).toBe(false);
});

it.each([
	"../secret.txt",
	"a/../../secret.txt",
	"a\\..\\secret.txt",
	"%2e%2e/secret.txt",
	"a/%2E%2E/b",
	"%2e%2e/100%.html",
	"%2e%2e%2fsecret.txt",
	"..?",
	"..#.html",
	"..%3Fx",
	"a/..%23/b",
])("rejects preview path %s", (path) => {
	expect(hasTraversalSegment(path)).toBe(true);
});
