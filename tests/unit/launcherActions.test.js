import { beforeEach, expect, it, vi } from "vitest";

const openFile = vi.hoisted(() => vi.fn());
const openWebApp = vi.hoisted(() => vi.fn());
const runScript = vi.hoisted(() => vi.fn());
const openMarkdownApp = vi.hoisted(() => vi.fn());
vi.mock("lib/openFile", () => ({ default: openFile }));
vi.mock("lib/appLauncher/webApp", () => ({ default: openWebApp }));
vi.mock("lib/appLauncher/runScript", () => ({ default: runScript }));
vi.mock("pages/markdownPreview", () => ({ openMarkdownApp }));
const open = vi.hoisted(() => vi.fn());
const showError = vi.hoisted(() => vi.fn());
vi.mock("utils/codeHighlight", () => ({ escapeHtml: (text) => text }));
vi.mock("native/browser", () => ({ default: { open } }));
vi.mock("utils/helpers", () => ({ default: { error: showError } }));

const { default: toWebsiteUrl } = await import("lib/appLauncher/websiteUrl");
const { default: runAction } = await import("lib/appLauncher/actions");
const { getAppTitle } = await import("lib/appLauncher/appFile");

beforeEach(() => vi.clearAllMocks());

it.each([
	["example.com", "https://example.com"],
	["example.com:8080/a", "https://example.com:8080/a"],
	["http://example.com", "http://example.com"],
	["mailto:me@example.com", "mailto:me@example.com"],
	["tel:5551234", "tel:5551234"],
	["tel:911", "tel:911"],
	["localhost:3000", "http://localhost:3000"],
	["192.168.1.5:8080/a", "http://192.168.1.5:8080/a"],
	["localhost.example.com", "https://localhost.example.com"],
])("reads %s as %s", (value, url) => {
	expect(toWebsiteUrl(value)).toBe(url);
});

it("says so if the browser can't open a website", async () => {
	const action = { type: "website", value: "example.com" };
	await runAction({ id: "a", title: "A", action });
	const [url, , { onError }] = open.mock.lastCall;
	expect(url).toBe("https://example.com");
	onError("busy");
	expect(showError).toHaveBeenCalledWith("busy");
});

it.each([
	["content://media.documents/document/12", "single"],
	["content://storage.documents/tree/a%3Ab::a:b/notes.txt", undefined],
	["file:///storage/emulated/0/notes.txt", undefined],
])("opens %s in the editor in mode %s", async (value, mode) => {
	await runAction(createApp(value, "notes.txt"));
	expect(openFile).toHaveBeenCalledWith(value, { render: true, mode });
	expect(openWebApp).not.toHaveBeenCalled();
	expect(openMarkdownApp).not.toHaveBeenCalled();
});

it.each([
	["file:///calculator/index.html", undefined],
	["file:///calculator/main.HTM", "main.HTM"],
	["content://media.documents/document/12", "page.html"],
])("opens %s like an app", async (value, label) => {
	const app = createApp(value, label);
	await runAction(app);
	expect(openWebApp).toHaveBeenCalledWith(app);
	expect(openFile).not.toHaveBeenCalled();
});

it("shows a Markdown file without the editor", async () => {
	await runAction(createApp("file:///book/notes.md", "notes.md"));
	expect(openMarkdownApp).toHaveBeenCalledWith("file:///book/notes.md");
	expect(openFile).not.toHaveBeenCalled();
});

it("runs a script, which another app may open in the editor", async () => {
	const app = createApp("file:///notes.js", "notes.js");
	await runAction(app);
	expect(openFile).toHaveBeenCalled();
	expect(runScript).not.toHaveBeenCalled();
	app.action.type = "script";
	await runAction(app);
	expect(runScript).toHaveBeenCalledWith(app);
});

it.each([
	["file:///projects/calculator/index.html", "index.html", "calculator"],
	["file:///projects/my book/README.md", "README.md", "my book"],
	["file:///projects/tic.tac.html", "tic.tac.html", "tic.tac"],
	["content://media.documents/document/12", "index.html", "index"],
])("names the app of %s", (url, fileName, title) => {
	expect(getAppTitle(url, fileName)).toBe(title);
});

function createApp(value, label) {
	return { id: "a", title: "A", action: { type: "file", value, label } };
}
