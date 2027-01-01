// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const openLauncherLink = vi.hoisted(() => vi.fn());

vi.mock("fileSystem", () => ({ default: vi.fn() }));
vi.mock("lib/auth", () => ({ default: {} }));
vi.mock("lib/removeAds", () => ({ enablePro: vi.fn() }));
vi.mock("utils/helpers", () => ({ default: {} }));
vi.mock("handlers/incomingFiles", () => ({ default: vi.fn() }));
vi.mock("handlers/webLink", () => ({ default: async () => false }));
vi.mock("handlers/launcherLink", () => ({ default: openLauncherLink }));

const { default: handleIntent } = await import("handlers/intent");
const { createLauncherLink } = await import("lib/appLauncher/link");

beforeEach(() => {
	vi.clearAllMocks();
	localStorage.clear();
});

it("opens a link that Acode made, whatever the app's id", async () => {
	await open(createLauncherLink("my/app 1"));
	expect(openLauncherLink).toHaveBeenCalledWith("my/app 1", false);
});

it("keeps the same key, so older shortcuts go on working", () => {
	expect(createLauncherLink("github")).toBe(createLauncherLink("github"));
});

it.each([
	"acode://launcher/open/github",
	"acode://launcher/open/github/",
	"acode://launcher/open/github/null",
	"acode://launcher/open/github/wrong",
])("ignores %s from a website or another app", async (link) => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	await open(link);
	createLauncherLink("github");
	await open(link);
	expect(openLauncherLink).not.toHaveBeenCalled();
});

it("ignores a launch link that Android repeats", async () => {
	const data = createLauncherLink("github");
	await open(data, { isFromHistory: true });
	expect(openLauncherLink).not.toHaveBeenCalled();
});

function open(data, intent) {
	const isLaunch = Boolean(intent);
	return handleIntent(
		{ action: "android.intent.action.VIEW", data, ...intent },
		{ isLaunch },
	);
}
