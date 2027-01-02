import { beforeEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";

const platform = vi.hoisted(() => ({ androidIntents: false }));
const chooseFile = vi.hoisted(() => vi.fn());

vi.mock("lib/platform", () => ({ default: platform }));
vi.mock("pages/fileBrowser", () => ({ default: chooseFile }));

const { default: getActionFields } = await import(
	"pages/launcherApp/actionFields"
);

beforeEach(() => {
	platform.androidIntents = false;
	vi.stubGlobal("strings", strings);
});

it("offers phone apps only on Android", () => {
	expect([...getActionFields().keys()]).toEqual(["website", "file", "script"]);
	platform.androidIntents = true;
	expect([...getActionFields().keys()]).toContain("phoneApp");
});

it("names the app after the chosen file's folder", async () => {
	const url = "file:///projects/calculator/index.html";
	chooseFile.mockResolvedValueOnce({ url, name: "index.html" });
	expect(await getActionFields().get("file").pick()).toEqual({
		value: url,
		label: "index.html",
		title: "calculator",
	});
});

it("takes only a JavaScript file of this device as a script", async () => {
	const { pick } = getActionFields().get("script");
	const url = "file:///scripts/notes.js";
	chooseFile.mockResolvedValueOnce({ url, name: "notes.js" });
	expect(await pick()).toMatchObject({ value: url, title: "notes" });

	chooseFile.mockResolvedValueOnce({ url: "file:///a.txt", name: "a.txt" });
	await expect(pick()).rejects.toThrow(strings["launcher:choose-script"]);
	chooseFile.mockResolvedValueOnce({ url: "ftp://a/b.js", name: "b.js" });
	await expect(pick()).rejects.toThrow(strings["launcher:choose-script"]);
});

it("changes nothing if no file is chosen", async () => {
	chooseFile.mockRejectedValueOnce(new Error("Closed"));
	expect(await getActionFields().get("file").pick()).toBeUndefined();
});
