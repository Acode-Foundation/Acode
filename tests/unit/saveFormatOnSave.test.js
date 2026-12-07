import { Text } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";
import { detectEol, getEolSeparator, normalizeEol } from "../../src/utils/eol";
import { loadSourceModule } from "../helpers/loadSourceModule";

describe("formatOnSave (#2900)", () => {
	it("awaits async formatting before writing and keeps markChanged disabled during format", async () => {
		const deferred = createDeferred();
		let markChangedDuringFormat;
		const file = createFile("a", "unformatted");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async (key, selectIfNull, options) => {
				expect(key).toBe("format");
				expect(selectIfNull).toBe(false);
				expect(options).toEqual({ throwOnError: true });
				markChangedDuringFormat = file.markChanged;
				await deferred.promise;
				file.session.doc = Text.of(["formatted"]);
				file.docVersion += 1;
				return true;
			},
		});

		const savePromise = ctx.saveFile(file);
		await flushMicrotasks();

		expect(markChangedDuringFormat).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(file.markSaved).not.toHaveBeenCalled();

		deferred.resolve();
		const result = await savePromise;

		expect(result).toBe(true);
		expect(file.markChanged).toBe(true);
		expect(ctx.writeFile).toHaveBeenCalledWith("formatted", "utf8");
		expect(file.markSaved).toHaveBeenCalledWith(
			expect.objectContaining({
				savedDoc: file.session.doc,
				savedVersion: 2,
			}),
		);
	});

	it("skips formatting when active tab changes during async Save As exists() check", async () => {
		const existsDeferred = createDeferred();
		const fileA = createFile("a", "alpha", { uri: "file:///a.js" });
		const fileB = createFile("b", "beta", { uri: "file:///b.js" });
		const execSpy = vi.fn(async () => true);
		const ctx = createSaveHarness({
			files: [fileA, fileB],
			existsImpl: () => existsDeferred.promise,
			onExec: execSpy,
		});

		const savePromise = ctx.saveFile(fileA, true);
		await flushMicrotasks();
		ctx.manager.activeFile = fileB;
		existsDeferred.resolve(true);

		const result = await savePromise;

		expect(result).toBe(true);
		expect(execSpy).not.toHaveBeenCalled();
		expect(ctx.writeFile).toHaveBeenCalledWith("alpha", "utf8");
		expect(fileB.markSaved).not.toHaveBeenCalled();
	});

	it("aborts save, restores flags, and reports once when formatter throws", async () => {
		const formatError = new Error("Syntax error while formatting");
		const file = createFile("a", "broken");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async () => {
				throw formatError;
			},
		});

		const result = await ctx.saveFile(file);

		expect(result).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(file.markSaved).not.toHaveBeenCalled();
		expect(file.markChanged).toBe(true);
		expect(file.isSaving).toBe(false);
		expect(ctx.error).toHaveBeenCalledTimes(1);
		expect(ctx.error).toHaveBeenCalledWith(formatError);
	});

	it("does not call helpers.error for automatic save when formatter throws", async () => {
		const file = createFile("a", "broken");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async () => {
				throw new Error("Syntax error");
			},
		});

		const result = await ctx.saveFile(file, false, { automatic: true });

		expect(result).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(ctx.error).not.toHaveBeenCalled();
		expect(file.isSaving).toBe(false);
	});

	it("aborts save without writing if file is closed while async formatting runs", async () => {
		const deferred = createDeferred();
		const file = createFile("a", "content");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async () => {
				await deferred.promise;
				return true;
			},
		});

		const savePromise = ctx.saveFile(file);
		await flushMicrotasks();
		file.tab = null;
		deferred.resolve();

		const result = await savePromise;

		expect(result).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(file.markSaved).not.toHaveBeenCalled();
	});

	it("still saves when no formatter is configured", async () => {
		const acodeCtx = createAcodeHarness();
		const file = createFile("a", "plain text");
		acodeCtx.manager.activeFile = file;

		const saveCtx = createSaveHarness({
			files: [file],
			onExec: (key, selectIfNull, options) =>
				key === "format" && acodeCtx.acode.format(selectIfNull, options),
		});

		const result = await saveCtx.saveFile(file);

		expect(result).toBe(true);
		expect(acodeCtx.toast).toHaveBeenCalledTimes(1);
		expect(saveCtx.writeFile).toHaveBeenCalledWith("plain text", "utf8");
	});

	it("acode.exec forwards arguments and acode.format honors options.throwOnError", async () => {
		const err = new Error("formatter boom");
		const acodeCtx = createAcodeHarness({
			commands: {
				format: vi.fn((selectIfNull, options) =>
					acodeCtx.acode.format(selectIfNull, options),
				),
			},
		});
		const file = createFile("a", "code");
		acodeCtx.manager.activeFile = file;
		acodeCtx.settings.value.formatter.javascript = "broken-fmt";
		acodeCtx.acode.registerFormatter(
			"broken-fmt",
			["*"],
			async () => {
				throw err;
			},
			"Broken",
		);

		const defaultResult = await acodeCtx.acode.exec("format", false);
		expect(defaultResult).toBe(false);
		expect(acodeCtx.error).toHaveBeenCalledTimes(1);
		expect(acodeCtx.error).toHaveBeenCalledWith(err);

		await expect(
			acodeCtx.acode.exec("format", false, { throwOnError: true }),
		).rejects.toThrow(err);
		expect(acodeCtx.error).toHaveBeenCalledTimes(1);
	});

	it("commands.format restores cursor only if activeFile did not change during formatting", async () => {
		const fileA = createFile("a", "one");
		const fileB = createFile("b", "two");
		const gotoLine = vi.fn();
		const formatDeferred = createDeferred();
		const formatSpy = vi.fn(async () => {
			await formatDeferred.promise;
			return true;
		});
		const manager = {
			files: [fileA, fileB],
			activeFile: fileA,
			getFile: (id) => manager.files.find((f) => f.id === id),
			editor: {
				getCursorPosition: () => ({ row: 4, column: 7 }),
				gotoLine,
			},
		};
		const commands = loadCommandsHarness(manager, formatSpy);

		const pendingSameTab = commands.format(false, { throwOnError: true });
		await flushMicrotasks();
		formatDeferred.resolve();
		expect(await pendingSameTab).toBe(true);
		expect(formatSpy).toHaveBeenCalledWith(false, { throwOnError: true });
		expect(gotoLine).toHaveBeenCalledWith(4, 7);

		gotoLine.mockClear();
		const switchDeferred = createDeferred();
		formatSpy.mockImplementationOnce(async () => {
			await switchDeferred.promise;
			return true;
		});
		const pendingSwitchedTab = commands.format(false, { throwOnError: true });
		await flushMicrotasks();
		manager.activeFile = fileB;
		switchDeferred.resolve();

		expect(await pendingSwitchedTab).toBe(true);
		expect(gotoLine).not.toHaveBeenCalled();
	});

	it("aborts save without writing or calling helpers.error when a registered formatter returns false", async () => {
		const acodeCtx = createAcodeHarness({
			commands: {
				format: vi.fn((selectIfNull, options) =>
					acodeCtx.acode.format(selectIfNull, options),
				),
			},
		});
		const file = createFile("a", "invalid js (");
		acodeCtx.manager.activeFile = file;
		acodeCtx.settings.value.formatter.javascript = "prettier-like";
		acodeCtx.acode.registerFormatter(
			"prettier-like",
			["*"],
			async () => false,
			"Prettier",
		);

		expect(await acodeCtx.acode.format(false)).toBe(false);
		await expect(
			acodeCtx.acode.format(false, { throwOnError: true }),
		).rejects.toMatchObject({ alreadyReported: true });

		const saveCtx = createSaveHarness({
			files: [file],
			onExec: (key, selectIfNull, options) =>
				acodeCtx.acode.exec(key, selectIfNull, options),
		});

		const saved = await saveCtx.saveFile(file);

		expect(saved).toBe(false);
		expect(saveCtx.writeFile).not.toHaveBeenCalled();
		expect(file.markSaved).not.toHaveBeenCalled();
		expect(saveCtx.error).not.toHaveBeenCalled();
		expect(acodeCtx.error).not.toHaveBeenCalled();
		expect(file.isSaving).toBe(false);
	});

	it("records recovery state when edits happen while async formatting runs and formatter fails", async () => {
		const deferred = createDeferred();
		const file = createFile("a", "initial");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async () => {
				await deferred.promise;
				return false;
			},
		});

		const savePromise = ctx.saveFile(file);
		await flushMicrotasks();

		// User edits the document while async formatting is in flight
		file.session.doc = Text.of(["edited while formatting"]);
		deferred.reject(new Error("Formatter error"));

		const result = await savePromise;

		expect(result).toBe(false);
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(file.markChanged).toBe(true);
		expect(file.markEdited).toHaveBeenCalledWith({ exact: true });
		expect(file.scheduleCacheWrite).toHaveBeenCalledTimes(1);
		expect(ctx.manager.emit).toHaveBeenCalledWith("file-content-changed", file);
		expect(ctx.manager.onupdate).toHaveBeenCalledWith("file-changed");
		expect(ctx.manager.emit).toHaveBeenCalledWith("update", "file-changed");
	});

	it("leaves Save As filename, uri, and destination untouched when formatting fails", async () => {
		const fileA = createFile("a", "const x = ;", {
			filename: "a.js",
			uri: "file:///a.js",
		});
		const fileB = createFile("renamed", "existing", {
			filename: "renamed.js",
			uri: "file:///renamed.js",
		});
		const ctx = createSaveHarness({
			files: [fileA, fileB],
			existsImpl: async () => false,
			promptImpl: async () => "renamed.js",
			onExec: async () => {
				const err = new Error('Formatter "Prettier" failed');
				err.alreadyReported = true;
				throw err;
			},
		});

		const result = await ctx.saveFile(fileA, true);

		expect(result).toBe(false);
		expect(ctx.createFile).not.toHaveBeenCalled();
		expect(ctx.writeFile).not.toHaveBeenCalled();
		expect(ctx.addFile).not.toHaveBeenCalled();
		expect(fileA.uri).toBe("file:///a.js");
		expect(fileA.filename).toBe("a.js");
		expect(fileB.uri).toBe("file:///renamed.js");
		expect(fileA.isSaving).toBe(false);
	});

	it("records formatted document in recovery state when writeFile fails after formatting succeeds", async () => {
		const file = createFile("a", "unformatted");
		const ctx = createSaveHarness({
			files: [file],
			onExec: async () => {
				file.session.doc = Text.of(["formatted"]);
				return true;
			},
			writeFileImpl: async () => {
				throw new Error("Disk full");
			},
		});

		const result = await ctx.saveFile(file);

		expect(result).toBe(false);
		expect(file.markSaved).not.toHaveBeenCalled();
		expect(file.markEdited).toHaveBeenCalledWith({ exact: true });
		expect(file.scheduleCacheWrite).toHaveBeenCalledTimes(1);
		expect(ctx.error).toHaveBeenCalledTimes(1);
		expect(file.isSaving).toBe(false);
	});
});

function createDeferred() {
	let resolve;
	let reject;
	const promise = new Promise((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function flushMicrotasks() {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

function createFile(id, content, overrides = {}) {
	const textElement = { textContent: "" };
	return {
		id,
		type: "editor",
		filename: `${id}.js`,
		currentMode: "javascript",
		uri: `file:///${id}.js`,
		location: "file:///",
		encoding: "utf8",
		loaded: true,
		loading: false,
		isSaving: false,
		markChanged: true,
		docVersion: 1,
		eol: "unix",
		savedEol: "unix",
		savedMtime: 100,
		hasDiskConflict: false,
		tab: { querySelector: () => textElement },
		session: { doc: Text.of([content]) },
		markSaved: vi.fn(),
		markEdited: vi.fn(),
		scheduleCacheWrite: vi.fn(),
		refreshUnsavedState: vi.fn(),
		adoptEol: vi.fn(),
		...overrides,
	};
}

function createSaveHarness({
	files,
	onExec,
	existsImpl,
	promptImpl,
	writeFileImpl,
}) {
	const writeFile = vi.fn(writeFileImpl || (async () => true));
	const createFile = vi.fn(async () => {});
	const addFile = vi.fn();
	const error = vi.fn();
	const toast = vi.fn();
	const manager = {
		files,
		activeFile: files[0],
		TIMEOUT_VALUE: 10,
		getFile: (value, key = "id") => files.find((f) => f[key] === value) || null,
		emit: vi.fn(),
		onupdate: vi.fn(),
	};
	const fsEntry = {
		exists: existsImpl || (async () => true),
		createFile,
		readFile: async () =>
			files[0].session.doc.sliceString(0, files[0].session.doc.length),
		stat: async () => ({ modifiedDate: 100 }),
		writeFile,
	};
	const filesystem = Object.assign(() => fsEntry, {
		hasProvider: () => true,
	});
	const { default: saveFile } = loadSourceModule(
		"src/lib/saveFile.js",
		{
			fileSystem: filesystem,
			"@codemirror/state": { Text },
			"components/toast": toast,
			"dialogs/confirm": async () => true,
			"dialogs/prompt": promptImpl || (async () => "renamed.js"),
			"dialogs/select": async () => {},
			"lib/recents": {
				select: async () => ({ val: { url: "file:///" } }),
				addFolder: vi.fn(),
				addFile,
			},
			"pages/fileBrowser": {},
			"utils/eol": { detectEol, getEolSeparator, normalizeEol },
			"utils/helpers": {
				error,
				getStatMtime: (stat) => stat?.modifiedDate ?? null,
				fixFilename: (name) => name,
			},
			"utils/Url": { join: (dir, name) => `${dir}${name}` },
			"./config": { FILE_NAME_REGEX: /.+/ },
			"./editorFile": {},
			"./openFolder": { find: () => null },
			"./settings": { value: { formatOnSave: true } },
		},
		{
			editorManager: manager,
			strings: {
				saving: "Saving",
				"select folder": "Select folder",
				"enter file name": "Enter file name",
				"new file": "New file",
			},
			acode: { exec: onExec },
		},
	);
	return { saveFile, manager, writeFile, createFile, addFile, error, toast };
}

function createAcodeHarness({ commands = {} } = {}) {
	const error = vi.fn();
	const toast = vi.fn();
	const settings = {
		value: { formatter: {} },
		update: vi.fn(async () => {}),
		on: vi.fn(),
		off: vi.fn(),
	};
	const manager = { activeFile: null };
	const noopModule = {};
	const stubIds = [
		"fileSystem",
		"sidebarApps",
		"@codemirror/autocomplete",
		"@codemirror/commands",
		"@codemirror/language",
		"@codemirror/lint",
		"@codemirror/search",
		"@codemirror/state",
		"@codemirror/view",
		"@lezer/common",
		"@lezer/highlight",
		"@lezer/lr",
		"components/contextmenu",
		"components/inputhints",
		"components/page",
		"components/palette",
		"components/settingsPage",
		"components/sideButton",
		"components/terminal/loader",
		"components/terminal/terminalThemeManager",
		"components/terminal/terminalTouchSelection",
		"components/tutorial",
		"dialogs/alert",
		"dialogs/color",
		"dialogs/confirm",
		"dialogs/dialog",
		"dialogs/loader",
		"dialogs/multiPrompt",
		"dialogs/prompt",
		"dialogs/select",
		"handlers/keyboard",
		"handlers/windowResize",
		"lib/actionStack",
		"lib/editorFile",
		"lib/fileIndex",
		"lib/fileList",
		"lib/fileTypeHandler",
		"lib/fonts",
		"lib/fullscreen",
		"lib/notificationManager",
		"lib/orientation",
		"lib/projects",
		"lib/selectionMenu",
		"pages/fileBrowser",
		"theme/builder",
		"theme/list",
		"utils/color",
		"utils/keyboardEvent",
		"utils/Url",
		"./config",
		"./quickToolsAdapter",
		"./webview",
	];
	const dependencies = Object.fromEntries(
		stubIds.map((id) => [id, noopModule]),
	);
	const { default: acode } = loadSourceModule(
		"src/lib/acode.js",
		{
			...dependencies,
			"cm/commandRegistry": {
				getRegisteredCommands: () => [],
				refreshCommandKeymap: () => {},
				registerExternalCommand: () => {},
				removeExternalCommand: () => {},
				executeCommand: () => false,
			},
			"cm/lsp/api": {},
			"cm/lsp/clientLoader": {
				getLoadedLspClient: () => null,
				setLspOptions: () => {},
			},
			"cm/lsp/formatter": { registerLspFormatter: () => {} },
			"cm/modelist": {
				addMode: () => {},
				getFormatAsMode: () => null,
				getModeForPath: () => ({ name: "text" }),
				getModes: () => [],
				getModesByName: () => ({}),
				removeMode: () => {},
			},
			"cm/themes": {},
			"components/toast": toast,
			"handlers/intent": {
				addIntentHandler: () => {},
				removeIntentHandler: () => {},
			},
			"lib/commands": commands,
			"lib/fileIcons": {},
			"lib/loadPlugins": {
				BROKEN_PLUGINS: new Set(),
				LOADED_PLUGINS: new Map(),
				onPluginLoadCallback: () => {},
				onPluginsLoadCompleteCallback: () => {},
			},
			"lib/openFolder": Object.assign({}, { addedFolder: [] }),
			"lib/settings": settings,
			"utils/codeHighlight": {
				applyHighlightStyles: () => {},
				clearHighlightCache: () => {},
				getHighlightStyleSheet: () => "",
				getHighlightStyles: () => [],
				HIGHLIGHT_CLASS: "",
				highlightCodeBlock: () => "",
				highlightLine: () => "",
			},
			"utils/encodings": { default: {}, decode: () => "", encode: () => "" },
			"utils/helpers": { error, toInternalUri: (u) => u },
		},
		{
			editorManager: manager,
			strings: { "please select a formatter": "Please select a formatter" },
			window: { editorManager: manager },
		},
	);
	return { acode, manager, settings, toast, error };
}

function loadCommandsHarness(manager, formatImpl) {
	const noopIds = [
		"fileSystem",
		"@codemirror/commands",
		"cm/editorReadOnly",
		"components/sidebar",
		"components/terminal/loader",
		"dialogs/confirm",
		"dialogs/loader",
		"dialogs/prompt",
		"dialogs/select",
		"handlers/quickTools",
		"lib/recents",
		"utils/color/regex",
		"utils/helpers",
		"utils/Url",
		"./checkFiles",
		"./config",
		"./editorFile",
		"./lazyImports",
		"./openFile",
		"./openFolder",
		"./platform",
		"./runLazily",
		"./saveState",
		"./settings",
		"./showFileInfo",
	];
	const dependencies = Object.fromEntries(noopIds.map((id) => [id, {}]));
	const { default: commands } = loadSourceModule(
		"src/lib/commands.js",
		dependencies,
		{
			editorManager: manager,
			strings: {},
			acode: { format: formatImpl },
		},
	);
	return commands;
}
