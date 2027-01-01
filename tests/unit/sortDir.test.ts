// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("lib/adRewards", () => ({ default: {} }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("lib/fileIcons", () => ({ default: { icon: () => "icon" } }));
vi.mock("lib/startAd", () => ({
	isInterstitialReady: vi.fn(),
	requestBannerForPage: vi.fn(),
	showInterstitial: vi.fn(),
}));

const { default: helpers } = await import("utils/helpers");

it("lists folders first, ignores case and keeps the order of equal names", () => {
	expect(sortedNames({ sortByName: true })).toEqual([
		"Lib",
		"src",
		"a.txt",
		"B.txt",
		"readme",
		"README",
	]);
});

it("keeps the original order when sorting by name is off", () => {
	expect(sortedNames({ sortByName: false })).toEqual([
		"src",
		"Lib",
		"readme",
		"B.txt",
		"README",
		"a.txt",
	]);
});

function sortedNames({ sortByName }: { sortByName: boolean }) {
	const names = ["readme", "src/", "B.txt", "README", "Lib/", "a.txt"];
	const entries = names.map((name) => ({
		name: name.replace("/", ""),
		url: `file:///${name}`,
		isDirectory: name.endsWith("/"),
		isFile: !name.endsWith("/"),
	}));
	return helpers
		.sortDir(entries, { sortByName, showHiddenFiles: true })
		.map(({ name }: { name: string }) => name);
}
