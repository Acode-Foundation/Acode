// @vitest-environment happy-dom
import { createRequire } from "node:module";
import DOMPurify from "dompurify";
import tag from "html-tag-js";
import * as renderer from "pages/markdownPreview/renderer";
import Url from "utils/Url";
import { afterEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const DIRECTORY = "file:///storage/emulated/0/book/";
const files = new Map();

afterEach(() => {
	document.body.replaceChildren();
});

it.each([
	["a Markdown file", "notes.md", "notes.md"],
	["a Markdown file with a hash", "notes.md#top", "notes.md"],
	["a Markdown file with # in its name", "a%23b.md#top", "a#b.md"],
	["an encoded extension", "notes%2Emd#top", "notes.md"],
	["a malformed encoding", "100%.md", "100%.md"],
])("keeps the preview open for %s", async (_name, href, path) => {
	const { page, openFile } = await clickLink(href);

	expect(openFile).toHaveBeenCalledWith(DIRECTORY + path, { render: true });
	expect(page.isConnected).toBe(true);
});

it.each([
	["a text file", "notes.txt", "notes.txt"],
	[
		"a text file with .md# in its name",
		"notes.md%23backup.txt",
		"notes.md#backup.txt",
	],
	[
		"a text file with .md? in its name",
		"notes.md%3Fbackup.txt",
		"notes.md?backup.txt",
	],
	["a text file with .md in its hash", "notes.txt#a.md", "notes.txt"],
])("leaves the preview for %s", async (_name, href, path) => {
	const { page, openFile } = await clickLink(href);

	expect(openFile).toHaveBeenCalledWith(DIRECTORY + path, { render: true });
	expect(page.isConnected).toBe(false);
});

it("follows a Markdown link of an app without the editor", async () => {
	files.set(`${DIRECTORY}README.md`, "[notes](notes.md)");
	files.set(`${DIRECTORY}notes.md`, "# Notes");
	const { page, openFile, openMarkdownApp } = loadPreview();
	await openMarkdownApp(`${DIRECTORY}README.md`);
	expect(page.classList.contains("standalone")).toBe(true);

	page.querySelector("a").click();
	await vi.waitFor(() => expect(page.textContent.trim()).toBe("Notes"));
	expect(openFile).not.toHaveBeenCalled();
});

async function clickLink(href) {
	const { page, openFile, openMarkdownPreview } = loadPreview();
	await openMarkdownPreview({
		filename: "test.md",
		uri: `${DIRECTORY}test.md`,
		session: { doc: `[link](${href})` },
	});
	page.querySelector("a").click();
	await vi.waitFor(() => expect(openFile).toHaveBeenCalled());

	return { page, openFile };
}

function loadPreview() {
	const page = createPage();
	const openFile = vi.fn();
	const { default: openMarkdownPreview, openMarkdownApp } = loadSourceModule(
		"src/pages/markdownPreview/index.js",
		{
			"./style.scss": {},
			"./localImages": async () => [],
			"./renderer": renderer,
			fileSystem: (url) => ({ readFile: async () => files.get(url) }),
			"cm/editorUtils": { getDocText: (text) => text },
			"components/page": () => page,
			dompurify: DOMPurify,
			"lib/actionStack": { push: vi.fn(), remove: vi.fn() },
			"lib/openFile": openFile,
			"utils/codeHighlight": { initHighlighting: vi.fn() },
			"utils/encodings": {
				decode: async (text) => text,
				detectEncoding: async () => "UTF-8",
			},
			"utils/helpers": { error: vi.fn() },
			"utils/Url": Url,
		},
		{
			tag,
			app: document.body,
			editorManager: { on: vi.fn(), off: vi.fn(), getFile: vi.fn() },
		},
	);

	return { page, openFile, openMarkdownPreview, openMarkdownApp };
}

function createPage() {
	const page = document.createElement("section");
	Object.defineProperty(page, "body", {
		set: (body) => page.replaceChildren(body),
	});
	page.settitle = vi.fn();
	page.hide = () => {
		page.onhide();
		page.remove();
	};
	return page;
}
