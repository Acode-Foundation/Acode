import { Text } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectEol, getEolSeparator, normalizeEol } from "../../src/utils/eol";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("format on save", () => {
	it("writes the formatted text only after an async formatter finishes", async () => {
		const formatting = createDeferred();
		const file = createFile("unformatted");
		let markChangedDuringFormat;
		const ctx = createSaveHarness(file, async () => {
			markChangedDuringFormat = file.markChanged;
			await formatting.promise;
			file.session.doc = Text.of(["formatted"]);
		});

		const saving = ctx.saveFile(file);
		await flushMacrotask();
		expect(ctx.writeFile).not.toHaveBeenCalled();

		formatting.resolve();
		expect(await saving).toBe(true);
		expect(markChangedDuringFormat).toBe(false);
		expect(file.markChanged).toBe(true);
		expect(file.markEdited).toHaveBeenCalledWith({ exact: true });
		expect(ctx.writeFile).toHaveBeenCalledWith("formatted", "utf8");
	});

	it("still saves the unformatted text when the formatter fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const file = createFile("broken (");
		const ctx = createSaveHarness(file, async () => {
			throw new Error("Syntax error");
		});

		expect(await ctx.saveFile(file)).toBe(true);
		expect(file.markChanged).toBe(true);
		expect(file.markEdited).not.toHaveBeenCalled();
		expect(ctx.writeFile).toHaveBeenCalledWith("broken (", "utf8");
	});

	it("does not write when the tab closes while formatting", async () => {
		const formatting = createDeferred();
		const file = createFile("content");
		const ctx = createSaveHarness(file, () => formatting.promise);

		const saving = ctx.saveFile(file);
		await flushMacrotask();
		file.tab = null;
		formatting.resolve();

		expect(await saving).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
	});
});

describe("review prompt", () => {
	it("counts manual saves but not automatic ones", async () => {
		const file = createFile("content");
		const ctx = createSaveHarness(file, () => {});

		expect(await ctx.saveFile(file, false, { automatic: true })).toBe(true);
		expect(ctx.recordSave).not.toHaveBeenCalled();

		expect(await ctx.saveFile(file)).toBe(true);
		expect(ctx.recordSave).toHaveBeenCalledTimes(1);
	});
});

describe("prettier formatter", () => {
	it("does not overwrite the editor when its document changed while formatting", async () => {
		const formatting = createDeferred();
		const file = createFile("const a=1");
		const editor = {
			state: { doc: file.session.doc },
			dispatch: vi.fn(),
		};
		const { formatActiveFileWithPrettier } = loadSourceModule(
			"src/lib/prettierFormatter.js",
			{
				fileSystem: () => ({ exists: async () => false }),
				acorn: { parse: () => ({}) },
				"cm/editorUtils": { getDocText: (doc) => doc.toString() },
				"cm/modelist": { getFormatAsMode: () => null },
				"components/toast": vi.fn(),
				"lib/settings": { value: {} },
				"prettier/plugins/babel": {},
				"prettier/plugins/estree": {},
				"prettier/plugins/graphql": {},
				"prettier/plugins/html": {},
				"prettier/plugins/markdown": {},
				"prettier/plugins/postcss": {},
				"prettier/plugins/typescript": {},
				"prettier/plugins/yaml": {},
				"prettier/standalone": { format: () => formatting.promise },
				"utils/helpers": {},
				"utils/Url": { dirname: () => "file:///", join: (a, b) => a + b },
			},
			{ editorManager: { activeFile: file, editor } },
		);

		const result = formatActiveFileWithPrettier();
		await flushMacrotask();
		editor.state = { doc: Text.of(["const a=1;"]) };
		formatting.resolve("const a = 1;\n");

		expect(await result).toBe(false);
		expect(editor.dispatch).not.toHaveBeenCalled();
	});
});

function createDeferred() {
	let resolve;
	const promise = new Promise((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function flushMacrotask() {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

function createFile(content) {
	const textElement = { textContent: "" };
	return {
		id: "a",
		type: "editor",
		filename: "a.js",
		currentMode: "javascript",
		uri: "file:///a.js",
		encoding: "utf8",
		loaded: true,
		loading: false,
		markChanged: true,
		docVersion: 1,
		eol: "unix",
		savedEol: "unix",
		savedMtime: 100,
		tab: { querySelector: () => textElement },
		session: { doc: Text.of([content]) },
		markSaved: vi.fn(),
		markEdited: vi.fn(),
		refreshUnsavedState: vi.fn(),
		adoptEol: vi.fn(),
	};
}

function createSaveHarness(file, format) {
	const diskText = file.session.doc.toString();
	const writeFile = vi.fn(async () => true);
	const recordSave = vi.fn();
	const manager = {
		activeFile: file,
		TIMEOUT_VALUE: 10,
		getFile: () => null,
		emit: vi.fn(),
		onupdate: vi.fn(),
	};
	const filesystem = Object.assign(
		() => ({
			readFile: async () => diskText,
			stat: async () => ({ modifiedDate: 100 }),
			writeFile,
		}),
		{ hasProvider: () => true },
	);
	const { default: saveFile } = loadSourceModule(
		"src/lib/saveFile.js",
		{
			fileSystem: filesystem,
			"@codemirror/state": { Text },
			"components/toast": vi.fn(),
			"dialogs/confirm": async () => true,
			"dialogs/prompt": async () => null,
			"dialogs/select": async () => null,
			"lib/recents": { addFolder: vi.fn(), addFile: vi.fn() },
			"lib/reviewPrompt": { recordSave },
			"pages/fileBrowser": {},
			"utils/eol": { detectEol, getEolSeparator, normalizeEol },
			"utils/helpers": {
				error: vi.fn(),
				getStatMtime: (stat) => stat?.modifiedDate ?? null,
			},
			"utils/Url": {},
			"./config": {},
			"./editorFile": {},
			"./openFolder": {},
			"./settings": { value: { formatOnSave: true } },
		},
		{
			editorManager: manager,
			strings: { saving: "Saving" },
			acode: { exec: (key) => key === "format" && format() },
		},
	);
	return { saveFile, writeFile, recordSave };
}
