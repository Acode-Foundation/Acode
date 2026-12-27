import { createRequire } from "node:module";
import { expect, test } from "vitest";

const { findProblems } = createRequire(import.meta.url)(
	"../../dev/scripts/release.js",
);
const release = {
	tag: "v1.14.0",
	version: "1.14.0",
	versionCode: 1034,
	previousVersionCode: 1033,
	changelog: "# Change Log\n\n## v1.14.0\n\n- Fixes.\n",
	playNotes: "Fixes.\n",
	appStoreNotes: "Fixes.\n",
};

test("a complete release has no problems", () => {
	expect(findProblems(release)).toEqual([]);
});

test.each([
	["a tag for another version", { tag: "v1.14.1" }, "does not match"],
	["a reused versionCode", { previousVersionCode: 1034 }, "must be higher"],
	[
		"a changelog prefix match",
		{ changelog: "## v1.14.0-beta" },
		'no "## v1.14.0"',
	],
	["missing Play notes", { playNotes: null }, "changelogs/1034.txt"],
	["long Play notes", { playNotes: "a".repeat(501) }, "Play allows 500"],
	[
		"empty App Store notes",
		{ appStoreNotes: " \n" },
		"App Store release notes",
	],
	[
		"Android in App Store notes",
		{ appStoreNotes: "Android fix" },
		"App Review",
	],
])("%s stops the release", (_, change, message) => {
	const problems = findProblems({ ...release, ...change });
	expect(problems).toHaveLength(1);
	expect(problems[0]).toContain(message);
});
