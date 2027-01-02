// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());
const stat = vi.hoisted(() => vi.fn());
const connect = vi.hoisted(() => vi.fn());
const createPluginPage = vi.hoisted(() => vi.fn());
const toInternalUri = vi.hoisted(() => vi.fn());
const isCancelled = vi.hoisted(() => (error) => error?.code === 0);

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => files.has(url),
		readFile: async () => files.get(url),
		stat,
	}),
}));
vi.mock("lib/createPluginPage", () => ({ default: createPluginPage }));
vi.mock("lib/pluginContext", () => ({ connect }));
// Only needed to highlight code
vi.mock("cm/modelist", () => ({}));
vi.mock("cm/themes", () => ({}));
vi.mock("lib/settings", () => ({ default: {} }));
vi.mock("utils/helpers", () => ({ default: { isCancelled, toInternalUri } }));

const { default: runScript } = await import("lib/appLauncher/runScript");
const { getFileAction } = await import("lib/appLauncher/appFile");
const { default: isValidUserApp } = await import(
	"lib/appLauncher/isValidUserApp"
);

const url = "file:///scripts/notes.js";
const app = {
	id: "notes",
	title: "Notes",
	action: { type: "script", value: url, label: "notes.js" },
};
let output;

beforeEach(() => {
	files.clear();
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
	output = [];
	vi.stubGlobal("output", output);
	vi.stubGlobal("strings", {
		"an error occurred": "Something failed",
		"file has been deleted": "{file} is gone",
		"launcher:choose-script": "Choose a script",
		"launcher:script-failed": "{name} stopped: {error}",
	});
	stat.mockResolvedValue({ name: "notes.js" });
	connect.mockResolvedValue();
	createPluginPage.mockReturnValue({ id: "page" });
	toInternalUri.mockImplementation(async (folder) => `internal:${folder}`);
});

it("gives a script the URL of its folder and a page", async () => {
	files.set(url, "output.push(baseUrl, $page.id) // no newline at the end");
	await runScript(app);
	expect(output).toEqual(["internal:file:///scripts/", "page"]);
	expect(createPluginPage).toHaveBeenCalledWith("Notes", "launcher-notes");
});

it("runs only files that are scripts, whatever their label says", async () => {
	const text = "file:///scripts/notes.txt";
	const document = "content://media.documents/document/12";
	for (const value of [text, document]) files.set(value, "output.push('ran')");
	const run = (value) =>
		runScript({ ...app, action: { ...app.action, value } });

	await expect(run(text)).rejects.toThrow("Choose a script");
	stat.mockResolvedValueOnce({ name: "notes.txt" });
	await expect(run(document)).rejects.toThrow("Choose a script");
	stat.mockRejectedValueOnce("Permission denied");
	vi.spyOn(console, "warn").mockImplementationOnce(() => {});
	await expect(run(document)).rejects.toThrow("Choose a script");
	expect(output).toEqual([]);

	await run(document);
	expect(output).toEqual(["ran"]);
});

it("runs a script again, as it is now", async () => {
	files.set(url, "const a = await 1; output.push(a);");
	await runScript(app);
	files.set(url, "const a = await 2; output.push(a);");
	await runScript(app);
	expect(output).toEqual([1, 2]);
});

it("connects the session before the script runs", async () => {
	files.set(url, "output.push('script')");
	connect.mockImplementation(async () => void output.push("connected"));
	await runScript(app);
	expect(output).toEqual(["connected", "script"]);
});

it.each([
	["an error", "throw new Error('no $& internet')", "no $&amp; internet"],
	["a later error", "await null; throw 'stop'", "stop"],
	["a typing mistake", "const = 1", ""],
	["a name with cancel", "cancelOrder()", "cancelOrder is not defined"],
	["a file error", "throw { code: 1, message: 'Not found' }", "Not found"],
	["no reason", "throw undefined", "Something failed"],
	["a code", "throw { code: 5 }", "Something failed"],
	["HTML", "JSON.parse('<!DOCTYPE')", "Unexpected token '&lt;'"],
])("names the app that stopped because of %s", async (_, source, message) => {
	files.set(url, source);
	await expect(runScript(app)).rejects.toThrow(`Notes stopped: ${message}`);
});

it.each([
	"throw Object.assign(new Error('User cancelled'), { code: 0 })",
	"throw { code: 0 }",
])("ends quietly if the user changes their mind: %s", async (source) => {
	files.set(url, source);
	await expect(runScript(app)).resolves.toBeUndefined();
});

it("tells which script is missing", async () => {
	await expect(runScript(app)).rejects.toThrow("notes.js is gone");
});

it("gives a script of Android's picker its location instead of a URL", async () => {
	const value = "content://storage.documents/tree/a::a/notes.js";
	files.set(value, "output.push(baseUrl, scriptUrl)");
	await runScript({ ...app, action: { ...app.action, value } });
	expect(output).toEqual(["", value]);
	expect(toInternalUri).not.toHaveBeenCalled();
});

it.each([
	["file:///a/index.html", "index.html", "file"],
	["file:///a/README.md", "README.md", "file"],
	["file:///a/main.js", "main.js", "script"],
	["sftp://host/main.js", "main.js", undefined],
	["file:///a/style.css", "style.css", undefined],
])("makes an app of %s", (value, label, type) => {
	expect(getFileAction(value, label)).toEqual(type && { type, value, label });
});

it("never accepts a saved script from a server", () => {
	const withUrl = (value) => ({ ...app, action: { ...app.action, value } });
	expect(isValidUserApp(app)).toBe(true);
	expect(isValidUserApp(withUrl("https://example.com/notes.js"))).toBe(false);
	expect(isValidUserApp(withUrl("ftp://example.com/notes.js"))).toBe(false);
});
