// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parse } from "@babel/parser";
import {
	Compartment,
	EditorSelection,
	EditorState,
	Text,
} from "@codemirror/state";
import { EditorView, placeholder } from "@codemirror/view";
import {
	blurEditorIfReadOnly,
	createEditorReadOnlyExtension,
} from "cm/editorReadOnly";
import tag from "html-tag-js";
import {
	detectEol,
	EOL_VERSION,
	getEolSeparator,
	normalizeEol,
} from "utils/eol";
import { readRemoteFilePreview } from "utils/remoteFilePreview";
import { afterEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	document.body.replaceChildren();
});

const managerSource = readFileSync("src/lib/editorManager.js", "utf8");
const managerBody = parse(managerSource, {
	sourceType: "module",
	plugins: ["jsx"],
}).program.body.find(
	(node) =>
		node.type === "FunctionDeclaration" && node.id.name === "EditorManager",
).body.body;

function setup() {
	vi.useFakeTimers();
	const cache = new Map([["file:///local.js", "local content"]]);
	const read = vi.fn(async (uri, encoding) => {
		const value = cache.get(uri);
		return ArrayBuffer.isView(value)
			? new TextDecoder(encoding).decode(value)
			: value;
	});
	const write = vi.fn(async (uri, text) => cache.set(uri, text));
	const stat = vi.fn(async () => ({}));
	const remote = {
		exists: async () => true,
		stat,
		readFile: vi.fn(async () => "remote content"),
	};
	const remoteFactory = vi.fn(() => remote);
	const localFs = (uri) => ({
		exists: async () => cache.has(uri),
		readFile: (encoding) => read(uri, encoding),
		stat: () => stat(uri),
		writeFile: (text) => write(uri, text),
		createFile: (name, text) => write(`${uri}/${name}`, text),
		delete: async () => cache.delete(uri),
		renameTo: async (name) => {
			const target = `${uri.slice(0, uri.lastIndexOf("/"))}/${name}`;
			cache.set(target, cache.get(uri));
			cache.delete(uri);
			return target;
		},
	});
	const url = {
		join: (...parts) => parts.join("/"),
		basename: (value) => value.split("/").at(-1),
		getProtocol: (value) => `${value.split(":")[0]}:`,
	};
	const filesystem = loadSourceModule("src/fileSystem/index.js", {
		"lib/ajax": { get: remote.readFile },
		"utils/encodings": { decode: (value) => value },
		"utils/Url": url,
		"./alpine": { test: () => false, createFs: localFs },
		"./internalFs": {
			test: (uri) => uri.startsWith("file:"),
			createFs: localFs,
		},
		"./externalFs": {
			test: (uri) => uri.startsWith("content:"),
			createFs: localFs,
		},
		"./ftp": {
			test: (uri) => uri.startsWith("ftp:"),
			fromUrl: remoteFactory,
		},
		"./sftp": {
			test: (uri) => uri.startsWith("sftp:"),
			fromUrl: remoteFactory,
		},
	});
	const { default: fs, onProviderRegistered } = filesystem;
	const settings = { value: {}, on: vi.fn(), off: vi.fn() };
	const manager = {
		TIMEOUT_VALUE: 0,
		files: [],
		activeFile: null,
		header: {},
		emit: vi.fn(),
		onupdate: vi.fn(),
		getFile: (id, key = "id") => manager.files.find((file) => file[key] === id),
		addFile: (file) => manager.files.push(file),
	};
	// Use the actual registration handler, with the same registry used by EditorFile.
	const registration = managerBody.find(
		(node) =>
			node.type === "ExpressionStatement" &&
			node.expression.callee?.name === "onProviderRegistered",
	);
	vm.runInNewContext(
		managerSource.slice(registration.start, registration.end),
		{
			onProviderRegistered,
			manager,
			console,
			appSettings: settings,
			checkFiles: (test) => checkFiles(test),
		},
	);
	const toast = vi.fn(),
		log = vi.fn();
	const confirm = vi.fn(async () => false);
	const error = vi.fn();
	const helpers = {
		normalizeMtime: (value) => value ?? null,
		getStatMtime: (value) => value?.modifiedDate ?? null,
		error,
		getIconForFile: () => "file",
		getVirtualPath: (value) => value,
		fixFilename: (value) => value,
		hasMemoryToOpen: () => true,
		isLargeFile: () => false,
		isMemoryError: (error) => error.message.includes("OutOfMemoryError"),
	};
	const { default: checkFiles } = loadSourceModule(
		"src/lib/checkFiles.js",
		{
			fileSystem: fs,
			"@codemirror/state": { Text },
			"dialogs/alert": vi.fn((_title, _message, onHide) => onHide()),
			"dialogs/confirm": confirm,
			"utils/eol": { detectEol },
			"utils/helpers": helpers,
		},
		{
			editorManager: manager,
			window: { editorManager: manager },
			strings: { "file has been deleted": "{file} deleted" },
		},
	);
	const selectLocation = vi.fn(async () => ({
		val: { url: "file:///export" },
	}));
	const { default: saveFile } = loadSourceModule(
		"src/lib/saveFile.js",
		{
			fileSystem: filesystem,
			"@codemirror/state": { Text },
			"cm/editorUtils": { getDocText: (doc) => doc.toString() },
			"components/toast": toast,
			"dialogs/confirm": confirm,
			"dialogs/prompt": async () => "",
			"dialogs/select": {},
			"lib/recents": {
				select: selectLocation,
				addFolder: vi.fn(),
			},
			"lib/reviewPrompt": { recordSave: vi.fn() },
			"pages/fileBrowser": {},
			"utils/helpers": helpers,
			"utils/Url": url,
			"utils/eol": { detectEol, getEolSeparator, normalizeEol },
			"./config": {},
			"./editorFile": {},
			"./openFolder": {},
			"./settings": settings,
		},
		{ editorManager: manager, strings: {} },
	);
	const unused = Object.fromEntries(
		[
			"dialogs/confirm",
			"handlers/editorFileTab",
			"handlers/tabContextMenu",
			"dompurify",
			"utils/mimeTypes",
			"utils/codeHighlight",
			"utils/Path",
			"./openFolder",
			"./runLazily",
			"cm/editorReadOnly",
		].map((id) => [id, {}]),
	);
	const { default: EditorFile, AUTO_SAVE } = loadSourceModule(
		"src/lib/editorFile.js",
		{
			...unused,
			"components/quickTools": { $toggler: document.createElement("span") },
			"handlers/quickTools": vi.fn(),
			"lib/quickToolsAdapter": { visible: () => false },
			"utils/haptic": vi.fn(),
			"utils/motion": { animateChildrenLayout() {} },
			fileSystem: filesystem,
			"@codemirror/state": { EditorState, EditorSelection },
			"cm/editorUtils": { getDocText: (doc) => doc.toString() },
			"cm/modelist": {
				getModeForPath: () => "text",
				getMode: () => ({ name: "text" }),
			},
			"components/sidebar": { hide: vi.fn() },
			"components/toast": toast,
			"components/tile": () => {
				const tile = document.createElement("li");
				tile.innerHTML = '<span class="text"></span>';
				tile.tail = vi.fn();
				return tile;
			},
			"html-tag-js": tag,
			"utils/Url": url,
			"utils/remoteFilePreview": { readRemoteFilePreview },
			"utils/eol": { detectEol, getEolSeparator, normalizeEol },
			"utils/helpers": helpers,
			"./config": { DEFAULT_FILE_SESSION: "default" },
			"./recommendModePlugin": vi.fn(),
			"./settings": settings,
			"./saveFile": saveFile,
		},
		{
			document,
			window: { log },
			tag,
			editorManager: manager,
			CACHE_STORAGE: "file:///cache",
			strings: { "error-no-memory": "Not enough memory" },
		},
	);
	EditorFile.prototype.setMode = vi.fn();
	EditorFile.prototype.render = function () {
		manager.activeFile = this;
	};
	const { default: restoreFiles } = loadSourceModule(
		"src/lib/restoreFiles.js",
		{
			fileSystem: filesystem,
			"utils/eol": { EOL_VERSION },
			"./editorFile": EditorFile,
		},
	);
	return {
		AUTO_SAVE,
		EditorFile,
		checkFiles,
		saveFile,
		helpers,
		settings,
		confirm,
		error,
		stat,
		cache,
		read,
		write,
		remote,
		remoteFactory,
		fs,
		manager,
		toast,
		log,
		selectLocation,
		restoreFiles,
	};
}

it("restores populated and empty recovery caches as usable documents for every filesystem", async () => {
	const f = setup();
	const records = [
		"file",
		"content",
		"ftp",
		"sftp",
		"https",
		"gh",
		"plugin",
	].map((protocol, index) => {
		const text = index % 2 ? "unsaved content" : "";
		f.cache.set(`file:///cache/${protocol}`, text);
		return {
			id: protocol,
			filename: "file.js",
			uri: `${protocol}://example/file.js`,
			render: protocol === "gh",
			isUnsaved: !!text,
			docVersion: 7,
			savedVersion: text ? 4 : 7,
			cacheVersion: 7,
			savedMtime: 100,
			diskMtime: 200,
			hasDiskConflict: !!text,
			pinned: true,
			editable: protocol !== "https",
			encoding: "utf-16le",
			scrollTop: 120,
			cursorPos: { ranges: [{ from: text ? 5 : 0, to: text ? 5 : 0 }] },
		};
	});
	await f.restoreFiles(records);
	await Promise.all(f.manager.files.map((file) => file.load()));
	for (const [index, file] of f.manager.files.entries()) {
		const record = records[index];
		expect(file.loaded).toBe(true);
		expect(file.loading).toBe(false);
		expect(file.session.doc.toString()).toBe(f.cache.get(file.cacheFile));
		expect(file.session.selection.main.head).toBe(
			record.cursorPos.ranges[0].to,
		);
		for (const key of [
			"isUnsaved",
			"docVersion",
			"savedVersion",
			"cacheVersion",
			"savedMtime",
			"diskMtime",
			"hasDiskConflict",
			"pinned",
			"editable",
			"encoding",
		])
			expect(file[key]).toBe(record[key]);
		expect(file.lastScrollTop).toBe(120);
		expect(file.canSave).toBe(true);
		expect(f.read).toHaveBeenCalledWith(file.cacheFile, "utf-8");
	}
	const github = f.manager.activeFile;
	await github.save();
	expect(f.toast).toHaveBeenCalledWith("File provider unavailable");
	await github.saveAs(); // Cancelling the filename prompt still proves Save As is available.
	expect(f.selectLocation).toHaveBeenCalledOnce();
	github.session = EditorState.create({ doc: "new offline edit" });
	github.markEdited();
	await github.writeToCache();
	expect(f.cache.get(github.cacheFile)).toBe("new offline edit");
	expect(github.isUnsaved).toBe(true);
	await vi.advanceTimersByTimeAsync(65000);
	expect(github.tab).not.toBeNull();
	expect(f.cache.get(github.cacheFile)).toBe("new offline edit");
	f.fs.extend((uri) => /^(gh|plugin):/.test(uri), f.remoteFactory);
	await vi.runAllTimersAsync();
	expect(f.remoteFactory).not.toHaveBeenCalled();
	expect(f.remote.readFile).not.toHaveBeenCalled();
	expect(f.log).not.toHaveBeenCalled();
});

it("keeps uncached tabs idle, then resumes only matching open files without blocking local restoration", async () => {
	const f = setup();
	let finish;
	const response = new Promise((resolve) => {
		finish = resolve;
	});
	f.remote.readFile.mockReturnValue(response);
	await f.restoreFiles([
		{
			id: "pending",
			filename: "pending.js",
			uri: "custom://pending",
			cursorPos: { ranges: [{ from: 5, to: 5 }] },
		},
		{ id: "closed", filename: "closed.js", uri: "custom://closed" },
		{ id: "missing", filename: "missing.js", uri: "disabled://missing" },
		{
			id: "local",
			filename: "local.js",
			uri: "file:///local.js",
			render: true,
		},
		{ id: "http", filename: "remote.js", uri: "https://example/remote.js" },
		{ id: "closing", filename: "closing.js", uri: "custom://closing" },
	]);
	const [pending, closed, missing, local, http, closing] = f.manager.files;
	await local.flushCacheWrite();
	f.write.mockClear();
	expect(local.session.doc.toString()).toBe("local content");
	expect(http.loading).toBe(true);
	const firstAttempt = pending.load();
	await firstAttempt;
	expect(pending.load()).not.toBe(firstAttempt); // No promise is waiting for a plugin.
	await pending.load();
	expect(pending.loaded).toBe(false);
	expect(pending.loading).toBe(false);
	await pending.writeToCache();
	expect(await pending.save()).toBe(false);
	expect(await pending.saveAs()).toBe(false);
	expect(f.write).not.toHaveBeenCalled();
	expect(f.selectLocation).not.toHaveBeenCalled();
	await closed.remove(true);
	await vi.advanceTimersByTimeAsync(65000);
	expect(pending.tab).not.toBeNull();
	expect(missing.tab).not.toBeNull();
	f.fs.extend((uri) => uri.startsWith("custom:"), f.remoteFactory);
	f.fs.extend((uri) => uri.startsWith("custom:"), f.remoteFactory);
	await vi.advanceTimersByTimeAsync(0);
	expect(f.remote.readFile).toHaveBeenCalledTimes(3);
	expect(pending.loading).toBe(true);
	const completion = Promise.all([pending.load(), http.load(), closing.load()]);
	await closing.remove(true);
	finish("remote content");
	await completion;
	expect(pending.session.doc.toString()).toBe("remote content");
	expect(pending.session.selection.main.head).toBe(5);
	expect(pending.loading).toBe(false);
	expect(pending.loaded).toBe(true);
	expect(closed.session).toBeNull();
	expect(closing.session).toBeNull();
	expect(http.session.doc.toString()).toBe("remote content");
	expect(f.manager.activeFile).toBe(local);
	expect(missing.loaded).toBe(false);
	expect(missing.loading).toBe(false);
	await pending.flushCacheWrite();
	expect(f.cache.get(pending.cacheFile)).toBe("remote content");
	expect(f.toast).not.toHaveBeenCalled();
	expect(f.log).not.toHaveBeenCalled();
});

it("caches unchanged and empty documents from both opening paths, then restores without source reads", async () => {
	for (const supplied of [false, true]) {
		for (const text of ["café", ""]) {
			const f = setup();
			f.cache.set("file:///local.js", text);
			const record = {
				id: "initial",
				uri: "file:///local.js",
				filename: "local.js",
				encoding: "utf-16le",
				isUnsaved: false,
			};
			await f.restoreFiles([{ ...record, ...(supplied ? { text } : {}) }]);
			const file = f.manager.files[0];
			await file.flushCacheWrite();
			expect(f.cache.get(file.cacheFile)).toBe(text);
			expect(file.isUnsaved).toBe(false);
			await file.flushCacheWrite();
			expect(f.write).toHaveBeenCalledOnce();
			// Recovery bytes are UTF-8 even when the original file uses UTF-16.
			const reopened = setup();
			reopened.cache.set(file.cacheFile, new TextEncoder().encode(text));
			await reopened.restoreFiles([record]);
			const restored = reopened.manager.files[0];
			expect(restored.session.doc.toString()).toBe(text);
			expect(restored.encoding).toBe("utf-16le");
			expect(reopened.read.mock.calls.map(([uri]) => uri)).toEqual([
				file.cacheFile,
			]);
			expect(reopened.write).not.toHaveBeenCalled();
		}
	}
});

it("retries a failed initial cache write and removes an in-flight cache when its tab closes", async () => {
	const f = setup();
	f.write.mockRejectedValueOnce(Error("disk full"));
	await f.restoreFiles([
		{ id: "retry", uri: "file:///local.js", filename: "local.js" },
	]);
	await vi.runAllTimersAsync();
	const file = f.manager.files[0];
	expect(f.cache.has(file.cacheFile)).toBe(false);
	expect(file.cacheVersion).not.toBe(file.docVersion);
	await file.flushCacheWrite();
	expect(f.cache.get(file.cacheFile)).toBe("local content");
	let finish;
	f.write.mockImplementationOnce(
		(uri, text) =>
			new Promise((resolve) => {
				finish = () => {
					f.cache.set(uri, text);
					resolve();
				};
			}),
	);
	file.session.setValue("new edit");
	const writing = file.flushCacheWrite();
	await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
	await file.remove(true);
	finish();
	await writing;
	await vi.runAllTimersAsync();
	expect(f.cache.has(file.cacheFile)).toBe(false);
	expect(file.session).toBeNull();
});

it("keeps the last complete backup when a cache write stops partway", async () => {
	const f = setup();
	await f.restoreFiles([
		{ id: "partial", uri: "file:///local.js", filename: "local.js" },
	]);
	await vi.runAllTimersAsync();
	const file = f.manager.files[0];
	expect(f.cache.get(file.cacheFile)).toBe("local content");
	f.write.mockImplementationOnce(async (uri) => {
		f.cache.set(uri, "");
		throw Error("killed");
	});
	file.session.setValue("new edit");
	await file.flushCacheWrite();
	expect(f.cache.get(file.cacheFile)).toBe("local content");
});

it("closes a restored tab instead of loading text the device can't hold", async () => {
	const f = setup();
	f.helpers.hasMemoryToOpen = vi.fn(() => false);
	await f.restoreFiles([
		{ id: "huge", uri: "file:///local.js", filename: "local.js" },
	]);
	await vi.runAllTimersAsync();
	expect(f.read.mock.calls.some(([uri]) => uri === "file:///local.js")).toBe(
		false,
	);
	expect(f.toast).toHaveBeenCalledWith("Unable to load: local.js");
});

it("keeps a backed-up tab and its backup when the device can't hold it", async () => {
	const f = setup();
	f.cache.set("file:///cache/backed", "unsaved edits");
	f.helpers.hasMemoryToOpen = vi.fn(() => false);
	await f.restoreFiles([
		{
			id: "backed",
			uri: "file:///local.js",
			filename: "local.js",
			isUnsaved: true,
		},
	]);
	await vi.runAllTimersAsync();
	const file = f.manager.files[0];
	expect(f.read).not.toHaveBeenCalled();
	expect(f.toast).toHaveBeenCalledOnce();
	expect(file.loaded).toBe(false);
	expect(f.cache.get("file:///cache/backed")).toBe("unsaved edits");
	f.helpers.hasMemoryToOpen = vi.fn(() => true);
	await file.load();
	expect(file.session.doc.toString()).toBe("unsaved edits");
});

it("loads large restored tabs one at a time, and small ones without waiting", async () => {
	const f = setup();
	for (const id of ["a", "b", "small"])
		f.cache.set(`file:///cache/${id}`, `${id} text`);
	f.stat.mockImplementation(async (uri) => ({ large: !uri.endsWith("small") }));
	f.helpers.isLargeFile = (stat) => stat.large;
	f.helpers.hasMemoryToOpen = vi.fn(() => true);
	const reads = [];
	f.read.mockImplementation(
		(uri) =>
			new Promise((resolve) => {
				reads.push({ uri, finish: () => resolve(f.cache.get(uri)) });
			}),
	);
	const restoring = f.restoreFiles(
		["a", "b", "small"].map((id) => ({
			id,
			uri: `file:///${id}.js`,
			filename: `${id}.js`,
		})),
	);
	await vi.runAllTimersAsync();
	expect(reads.map(({ uri }) => uri)).toEqual([
		"file:///cache/small",
		"file:///cache/a",
	]);
	expect(f.helpers.hasMemoryToOpen).toHaveBeenCalledTimes(2);
	for (const { finish } of [...reads]) finish();
	await vi.runAllTimersAsync();
	expect(reads.at(-1).uri).toBe("file:///cache/b");
	reads.at(-1).finish();
	await restoring;
	expect(f.manager.files.every((file) => file.loaded)).toBe(true);
});

it("lets the next large tab load when one ahead of it fails or is closed", async () => {
	const f = setup();
	for (const id of ["fails", "closed", "last"])
		f.cache.set(`file:///cache/${id}`, `${id} text`);
	f.helpers.isLargeFile = () => true;
	let fail;
	f.read.mockImplementationOnce(
		() =>
			new Promise((resolve, reject) => {
				fail = reject;
			}),
	);
	const restoring = f.restoreFiles(
		["fails", "closed", "last"].map((id) => ({
			id,
			uri: `file:///${id}.js`,
			filename: `${id}.js`,
		})),
	);
	await vi.runAllTimersAsync();
	const last = f.manager.files.find((file) => file.id === "last");
	await f.manager.files.find((file) => file.id === "closed").remove(true);
	fail(Error("unreadable"));
	await restoring;
	expect(last.session.doc.toString()).toBe("last text");
});

it("explains why the active tab is unloaded and retries when it is tapped", async () => {
	const f = setup();
	f.cache.set("file:///cache/backed", "unsaved edits");
	f.helpers.hasMemoryToOpen = vi.fn(() => false);
	await f.restoreFiles([
		{ id: "backed", uri: "file:///local.js", filename: "local.js" },
	]);
	const file = f.manager.activeFile;
	expect(file.loadError).toBe("Not enough memory");
	expect(f.manager.emit).toHaveBeenCalledWith("file-load-error", file);
	f.helpers.hasMemoryToOpen = vi.fn(() => true);
	file.makeActive();
	await vi.runAllTimersAsync();
	expect(file.loadError).toBeNull();
	expect(file.session.doc.toString()).toBe("unsaved edits");
});

it("keeps a backed-up tab when memory runs out while its backup is read", async () => {
	const f = setup();
	f.cache.set("file:///cache/backed", "unsaved edits");
	f.read.mockRejectedValueOnce(Error("OutOfMemoryError: too large"));
	await f.restoreFiles([
		{ id: "backed", uri: "file:///local.js", filename: "local.js" },
	]);
	await vi.runAllTimersAsync();
	const file = f.manager.files[0];
	expect(file.loadError).toBe("Not enough memory");
	expect(f.cache.get("file:///cache/backed")).toBe("unsaved edits");
	await file.load();
	expect(file.session.doc.toString()).toBe("unsaved edits");
});

it("checks a clean cache before saving, cancels safely, and shares overlapping overwrite requests", async () => {
	const f = setup();
	f.cache.set("file:///cache/stale", "old text");
	f.cache.set("file:///local.js", "external changes");
	await f.restoreFiles([
		{
			id: "stale",
			uri: "file:///local.js",
			filename: "local.js",
			isUnsaved: false,
		},
	]);
	const file = f.manager.files[0];
	expect(await file.save()).toBe(false);
	expect(f.cache.get(file.uri)).toBe("external changes");
	expect(f.cache.get(file.cacheFile)).toBe("old text");
	expect(file.hasDiskConflict).toBe(true);
	expect(file.isSaving).toBe(false);
	f.confirm.mockClear();
	expect(await file.save(f.AUTO_SAVE)).toBe(false);
	expect(f.confirm).not.toHaveBeenCalled();
	let approve;
	f.confirm.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				approve = resolve;
			}),
	);
	const saving = file.save();
	expect(file.save()).toBe(saving);
	await vi.waitFor(() => expect(approve).toBeTypeOf("function"));
	approve(true);
	expect(await saving).toBe(true);
	expect(f.confirm).toHaveBeenCalledOnce();
	expect(f.cache.get(file.uri)).toBe("old text");
	expect(file.isUnsaved).toBe(false);
	expect(file.hasDiskConflict).toBe(false);
});

it("verifies dirty recovery metadata and preserves unverifiable edits", async () => {
	for (const mtime of [10, 20, null]) {
		const f = setup();
		f.stat.mockResolvedValue({ modifiedDate: mtime });
		f.cache.set("file:///cache/dirty", "recovered edits");
		await f.restoreFiles([
			{
				id: "dirty",
				uri: "file:///local.js",
				filename: "local.js",
				isUnsaved: true,
				savedMtime: 10,
			},
		]);
		const file = f.manager.files[0];
		expect(await file.save()).toBe(mtime === 10);
		expect(f.confirm).toHaveBeenCalledTimes(mtime === 10 ? 0 : 1);
		expect(f.cache.get(file.uri)).toBe(
			mtime === 10 ? "recovered edits" : "local content",
		);
		expect(f.cache.get(file.cacheFile)).toBe("recovered edits");
	}
});

it("allows unchanged-source edits and stops failed or obsolete source verification", async () => {
	const f = setup();
	f.cache.set("file:///local.js", "local\r\ncontent");
	await f.restoreFiles([
		{ id: "safe", uri: "file:///local.js", filename: "local.js" },
	]);
	const file = f.manager.files[0];
	await file.flushCacheWrite();
	file.session.setValue("my edit");
	expect(await file.save(f.AUTO_SAVE)).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(file.uri)).toBe("my edit");
	f.read.mockRejectedValueOnce(Error("offline"));
	expect(await file.save()).toBe(false);
	expect(f.error).toHaveBeenCalledOnce();
	let finish;
	f.read.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			}),
	);
	const saving = file.save();
	await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
	await file.remove(true);
	const writes = f.write.mock.calls.length;
	finish("my edit");
	expect(await saving).toBe(false);
	expect(f.write).toHaveBeenCalledTimes(writes);
	await vi.runAllTimersAsync();
	expect(f.cache.has(file.cacheFile)).toBe(false);
});

it("continues resume checks past unavailable, failing, and read-only HTTP providers", async () => {
	const f = setup();
	f.cache.set("file:///local.js", "local\ncontent");
	f.cache.set("file:///cache/offline", "cached");
	f.cache.set("file:///cache/broken", "cached");
	f.cache.set("file:///cache/http", "remote content");
	await f.restoreFiles([
		{
			id: "local",
			uri: "file:///local.js",
			filename: "local.js",
			encoding: "utf-8",
		},
		{
			id: "http",
			uri: "https://example/file",
			filename: "file",
			readOnly: true,
		},
		{ id: "broken", uri: "broken://file", filename: "file" },
		{
			id: "offline",
			uri: "disabled://file",
			filename: "file",
			isUnsaved: true,
		},
		{ id: "pending", uri: "disabled://pending", filename: "pending" },
	]);
	await Promise.all(f.manager.files.map((file) => file.load()));
	f.fs.extend(
		(uri) => uri.startsWith("broken:"),
		() => ({
			exists: async () => {
				throw Error("offline");
			},
		}),
	);
	const warn = vi.fn();
	const { default: checkFiles } = loadSourceModule(
		"src/lib/checkFiles.js",
		{
			fileSystem: f.fs,
			"@codemirror/state": { Text },
			"dialogs/alert": vi.fn(),
			"dialogs/confirm": f.confirm,
			"utils/eol": { detectEol },
			"utils/helpers": { getStatMtime: () => null },
		},
		{
			editorManager: f.manager,
			window: { editorManager: f.manager },
			strings: {},
			console: { warn },
		},
	);
	f.cache.set("file:///local.js", "local\r\ncontent");
	f.read.mockClear();
	await checkFiles();
	expect(warn).toHaveBeenCalledOnce();
	expect(f.read).toHaveBeenCalledWith("file:///local.js", "utf-8");
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get("file:///cache/offline")).toBe("cached");
	expect(f.manager.getFile("local", "id").eol).toBe("windows");
	expect(f.manager.files.every((file) => file.tab)).toBe(true);
});

it("checks cached plugin tabs once their provider registers", async () => {
	const f = setup();
	f.settings.value.checkFiles = true;
	const file = await restorePluginFile(f);
	await f.checkFiles();
	expect(file.eol).toBe("windows");

	f.fs.extend((uri) => uri.startsWith("gh:"), f.remoteFactory);
	await vi.waitFor(() => expect(file.eol).toBe("unix"));
	expect(f.remoteFactory).toHaveBeenCalledOnce();
	expect(f.confirm).not.toHaveBeenCalled();
});

it("leaves cached plugin tabs alone when file checks are off", async () => {
	const f = setup();
	const file = await restorePluginFile(f);
	f.fs.extend((uri) => uri.startsWith("gh:"), f.remoteFactory);
	await vi.runAllTimersAsync();
	expect(f.remoteFactory).not.toHaveBeenCalled();
	expect(file.eol).toBe("windows");
});

it("keeps a plugin tab's location when its new provider cannot find the file yet", async () => {
	const f = setup();
	f.settings.value.checkFiles = true;
	const file = await restorePluginFile(f);
	const exists = vi.fn(async () => false);
	f.fs.extend(
		(uri) => uri.startsWith("gh:"),
		() => ({ ...f.remote, exists }),
	);
	await vi.waitFor(() => expect(exists).toHaveBeenCalled());
	await vi.runAllTimersAsync();
	expect(file.uri).toBe("gh://example/file.js");
	expect(file.isUnsaved).toBe(false);
});

it.each([
	["its provider registers", true],
	["the launch check runs", false],
])("checks a cached remote tab that is still loading when %s", async (_description, isPluginTab) => {
	const f = setup();
	f.settings.value.checkFiles = true;
	let finishCacheRead;
	f.read.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finishCacheRead = () => resolve("one\ntwo\n");
			}),
	);
	const restored = restorePluginFile(
		f,
		isPluginTab ? undefined : "sftp://example/file.js",
	);
	await vi.waitFor(() => expect(finishCacheRead).toBeTypeOf("function"));
	const [file] = f.manager.files;
	if (isPluginTab) {
		f.fs.extend((uri) => uri.startsWith("gh:"), f.remoteFactory);
		await vi.advanceTimersByTimeAsync(0);
	} else {
		await f.checkFiles();
	}
	expect(file.loaded).toBe(false);

	finishCacheRead();
	await restored;
	await vi.waitFor(() => expect(file.eol).toBe("unix"));
	expect(f.confirm).not.toHaveBeenCalled();
});

it("does not read an uncached tab again after loading it from disk", async () => {
	const f = setup();
	f.settings.value.checkFiles = true;
	await f.restoreFiles([
		{ id: "uncached", uri: "gh://example/file.js", filename: "file.js" },
	]);
	const [file] = f.manager.files;
	await file.load();
	f.fs.extend((uri) => uri.startsWith("gh:"), f.remoteFactory);
	await vi.waitFor(() => expect(file.loaded).toBe(true));
	await vi.runAllTimersAsync();
	expect(f.remote.readFile).toHaveBeenCalledOnce();
});

it("asks once when file checks overlap", async () => {
	const f = setup();
	const file = await restorePluginFile(f);
	f.remote.readFile.mockResolvedValue("new text");
	f.fs.extend((uri) => uri.startsWith("gh:"), f.remoteFactory);
	let answer;
	f.confirm.mockImplementation(
		() =>
			new Promise((resolve) => {
				answer = resolve;
			}),
	);
	const checks = [f.checkFiles(), f.checkFiles()];
	await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
	await vi.runAllTimersAsync();
	expect(f.confirm).toHaveBeenCalledOnce();
	answer(false);
	await Promise.all(checks);
	expect(f.confirm).toHaveBeenCalledOnce();
	expect(file.session.doc.toString()).toBe("one\ntwo\n");
});

it.each([
	["windows", "one\ntwo\n", "unix"],
	["unix", "one\r\ntwo\r\n", "windows"],
])("updates a restored %s tab after its line endings changed while closed", async (restoredEol, diskText, diskEol) => {
	const f = setup();
	const uri = "file:///restored-eol.txt";
	f.cache.set(uri, diskText);
	f.cache.set("file:///cache/restored-eol", "one\ntwo\n");
	await f.restoreFiles([
		{
			id: "restored-eol",
			uri,
			filename: "restored-eol.txt",
			isUnsaved: false,
			docVersion: 0,
			savedVersion: 0,
			savedMtime: 1,
			eol: restoredEol,
			savedEol: restoredEol,
		},
	]);
	const [file] = f.manager.files;
	expect(file.eol).toBe(restoredEol);
	f.stat.mockResolvedValue({ modifiedDate: 2 });

	await f.checkFiles();

	expect(file.eol).toBe(diskEol);
	expect(file.isUnsaved).toBe(false);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(await file.save()).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(uri)).toBe(diskText);
});

it.each([
	"cached text",
	"",
	undefined,
])("keeps the loading view for cache %j until the session is ready", (cached) => {
	const source = managerSource;
	const body = managerBody;
	const names = [
		"showLoadingEditor",
		"applyFileToEditor",
		"getShownViewport",
		"recreateActiveEditorState",
		"getRawEditorState",
		"isReusableEditorState",
	];
	const editor = new EditorView({ parent: document.body });
	const file = {
		type: "editor",
		filename: "file.js",
		loaded: false,
		loading: false,
		session: EditorState.create(),
		__cmSessionReady: true,
		__cmExtensionSignature: "test",
	};
	const loadingPreviews = new WeakMap();
	if (cached !== undefined) loadingPreviews.set(file, cached);
	const context = vm.createContext({
		editor,
		EditorState,
		placeholder,
		createEditorReadOnlyExtension,
		blurEditorIfReadOnly,
		canvasRenderer: false,
		loadingPreviews,
		manager: { activeFile: file },
		touchSelectionController: null,
		themeCompartment: new Compartment(),
		languageCompartment: new Compartment(),
		lspCompartment: new Compartment(),
		readOnlyCompartment: new Compartment(),
		getConfiguredThemeExtension: () => [],
		getBaseExtensionsFromOptions: () => [],
		getEditorExtensionSignature: () => "test",
		getFileLanguageSignature: () => "text",
		applyCurrentEditorOptions: vi.fn(),
		syncCommandKeymap: vi.fn(),
		shouldApplyLanguage: () => false,
		restoreViewport: vi.fn(),
		scheduleLspForFile: vi.fn(),
		syncEmmetForFile: vi.fn(),
	});
	// Run the actual render functions with a real EditorView; omit the unrelated app shell.
	vm.runInContext(
		body
			.filter(
				(node) =>
					node.type === "FunctionDeclaration" && names.includes(node.id.name),
			)
			.map((node) => source.slice(node.start, node.end))
			.join("\n"),
		context,
	);
	try {
		const savedSession = file.session;
		context.applyFileToEditor(file);
		const preview = editor.state;
		context.recreateActiveEditorState();
		expect(editor.state).toBe(preview);
		context.applyFileToEditor(file, { forceRecreate: true });
		expect(editor.state.doc.toString()).toBe(cached ?? "");
		expect(editor.state.readOnly).toBe(true);
		expect(editor.contentDOM.getAttribute("contenteditable")).toBe("false");
		expect(
			editor.dom.querySelector(".cm-placeholder")?.textContent ?? null,
		).toBe(cached === undefined ? "Loading file.js..." : null);
		if (cached === undefined) {
			file.loadError = "Not enough memory";
			context.applyFileToEditor(file);
			expect(editor.dom.querySelector(".cm-placeholder")?.textContent).toBe(
				"Not enough memory",
			);
		}
		expect(file.session).toBe(savedSession);
		file.session = EditorState.create({ doc: cached ?? "loaded text" });
		file.loaded = true;
		file.loading = false;
		context.applyFileToEditor(file);
		expect(editor.state).toBe(file.session);
		expect(editor.state.readOnly).toBe(false);
		expect(editor.dom.querySelector(".cm-placeholder")).toBeNull();
	} finally {
		editor.destroy();
	}
});

it("detects CRLF before CodeMirror normalization and toggles EOL as file state", async () => {
	const f = setup();
	f.cache.set("file:///lazy-crlf.txt", "lazy\r\ntext\r\n");
	const direct = new f.EditorFile("direct-crlf.txt", {
		id: "direct-crlf",
		uri: "file:///direct-crlf.txt",
		text: "one\r\ntwo\r\n",
		isUnsaved: false,
		render: false,
	});
	const lazy = new f.EditorFile("lazy-crlf.txt", {
		id: "lazy-crlf",
		uri: "file:///lazy-crlf.txt",
		render: false,
	});

	expect(direct.eol).toBe("windows");
	expect(direct.savedEol).toBe("windows");
	expect(direct.session.doc.toString()).toBe("one\ntwo\n");
	await lazy.load();
	expect(lazy.eol).toBe("windows");
	expect(lazy.savedEol).toBe("windows");

	direct.eol = "unix";
	expect(direct.eol).toBe("unix");
	expect(direct.session.doc.toString()).toBe("one\ntwo\n");
	expect(direct.isUnsaved).toBe(true);
	expect(f.manager.onupdate).toHaveBeenCalledWith("file-changed");
	expect(f.manager.emit).toHaveBeenCalledWith("update", "file-changed");

	direct.eol = "windows";
	expect(direct.isUnsaved).toBe(false);
});

it("saves the selected EOL instead of always writing LF", async () => {
	const f = setup();
	const uri = "file:///eol-save.txt";
	f.cache.set(uri, "one\r\ntwo\r\n");
	const file = new f.EditorFile("eol-save.txt", {
		id: "eol-save",
		uri,
		text: "one\r\ntwo\r\n",
		isUnsaved: false,
		render: false,
	});

	await file.save();
	expect(f.cache.get(uri)).toBe("one\r\ntwo\r\n");
	expect(file.isUnsaved).toBe(false);

	file.eol = "unix";
	expect(file.isUnsaved).toBe(true);
	await file.save();
	expect(f.cache.get(uri)).toBe("one\ntwo\n");
	expect(file.isUnsaved).toBe(false);

	file.eol = "windows";
	await file.save();
	expect(f.cache.get(uri)).toBe("one\r\ntwo\r\n");
	expect(file.isUnsaved).toBe(false);
});

it.each([
	["a mostly LF file", "a\nb\r\nc\nd\n", "a\nb\nc\nd\n"],
	["a mostly CRLF file", "a\r\nb\nc\r\nd\r\n", "a\r\nb\r\nc\r\nd\r\n"],
	["an LF file with a stray CR", "a\nx\ry\nc\n", "a\nx\ny\nc\n"],
])("saves %s with its main line ending", async (_description, before, after) => {
	const f = setup();
	const uri = "file:///mixed-eol.txt";
	f.cache.set(uri, before);
	const file = new f.EditorFile("mixed-eol.txt", {
		id: "mixed-eol",
		uri,
		render: false,
	});
	await file.load();

	expect(await file.save()).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(uri)).toBe(after);
});

it.each([
	["a manual save", {}, 1],
	["autosave", { automatic: true }, 1],
	["autosave without a saved modification time", { automatic: true }, null],
])("saves an unchanged mixed file restored from an older version through %s", async (_description, options, savedMtime) => {
	const f = setup();
	const file = await restoreMixedEolFile(f, { savedMtime });

	expect(await f.saveFile(file, false, options)).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(file.uri)).toBe("a\nb\nc\n");
	expect(file.eol).toBe("unix");
	expect(file.savedEol).toBe("unix");
});

it("autosaves edits to a mixed file restored without a saved modification time", async () => {
	const f = setup();
	const file = await restoreMixedEolFile(f, { savedMtime: null });
	const savedDoc = file.session.doc;
	file.session.setValue("a\nb\nc\nd\n");

	expect(await f.saveFile(file, false, { automatic: true, savedDoc })).toBe(
		true,
	);
	expect(f.cache.get(file.uri)).toBe("a\nb\nc\nd\n");
});

it.each([
	["windows", "a\nb\nc\n", null],
	["windows", "a\nb\r\nc\n", null],
	["windows", "a\nb\r\nc\n", 1],
	["unix", "a\r\nb\r\nc\r\n", null],
])("still blocks autosave when a %s file became %j on disk with saved time %s", async (savedEol, diskText, savedMtime) => {
	const f = setup();
	const file = await restoreMixedEolFile(f, {
		savedMtime,
		eol: savedEol,
		savedEol,
		eolVersion: EOL_VERSION,
	});
	f.cache.set(file.uri, diskText);
	f.stat.mockResolvedValue({ modifiedDate: 2 });
	const savedDoc = file.session.doc;
	file.session.setValue("a\nb\nc\nmine\n");

	expect(await f.saveFile(file, false, { automatic: true, savedDoc })).toBe(
		false,
	);
	expect(f.cache.get(file.uri)).toBe(diskText);
	expect(file.hasDiskConflict).toBe(true);
});

it("blocks autosave when a file opened in this session became mixed on disk", async () => {
	const f = setup();
	const uri = "file:///opened-crlf.txt";
	f.cache.set(uri, "a\r\nb\r\nc\r\n");
	const file = new f.EditorFile("opened-crlf.txt", {
		id: "opened-crlf",
		uri,
		render: false,
	});
	await file.load();
	const savedDoc = file.session.doc;
	f.cache.set(uri, "a\nb\r\nc\n");
	file.session.setValue("a\nb\nc\nmine\n");

	expect(await f.saveFile(file, false, { automatic: true, savedDoc })).toBe(
		false,
	);
	expect(f.cache.get(uri)).toBe("a\nb\r\nc\n");
});

it("keeps the EOL chosen for a file without line breaks", async () => {
	const f = setup();
	const uri = "file:///one-line.txt";
	f.cache.set(uri, "one");
	const file = new f.EditorFile("one-line.txt", {
		id: "one-line",
		uri,
		render: false,
	});
	await file.load();
	file.eol = "windows";
	expect(await file.save()).toBe(true);
	file.session.setValue("one\ntwo");

	expect(await file.save()).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(uri)).toBe("one\r\ntwo");
});

it.each([
	["an older version", undefined],
	["this version", EOL_VERSION],
])("keeps the saved EOL choice of a one-line file restored from %s", async (_description, eolVersion) => {
	const f = setup();
	const file = await restoreOneLineFile(f, { eolVersion, savedMtime: 1 });

	expect(await file.save()).toBe(true);
	expect(file.eol).toBe("windows");
	file.session.setValue("one\ntwo");
	expect(await file.save()).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(file.uri)).toBe("one\r\ntwo");
});

it.each([
	["its modification time changed", 1],
	["it has no modification time", null],
])("keeps the EOL choice of a one-line file during a file check when %s", async (_description, savedMtime) => {
	const f = setup();
	const file = await restoreOneLineFile(f, { savedMtime });
	f.stat.mockResolvedValue({ modifiedDate: 2 });

	await f.checkFiles();

	expect(file.eol).toBe("windows");
	expect(file.savedEol).toBe("windows");
	expect(file.isUnsaved).toBe(false);
});

it("keeps an EOL toggle made during a save unsaved", async () => {
	const f = setup();
	const uri = "file:///eol-race.txt";
	f.cache.set(uri, "one\ntwo\n");
	const file = new f.EditorFile("eol-race.txt", {
		id: "eol-race",
		uri,
		text: "one\ntwo\n",
		isUnsaved: false,
		render: false,
	});
	await vi.runAllTimersAsync();

	let finishWrite;
	let writeText;
	f.write.mockImplementationOnce((target, text) => {
		writeText = text;
		return new Promise((resolve) => {
			finishWrite = () => resolve(f.cache.set(target, text));
		});
	});
	file.eol = "windows";
	const saving = file.save();
	await vi.waitFor(() => expect(finishWrite).toBeTypeOf("function"));
	expect(writeText).toBe("one\r\ntwo\r\n");

	file.eol = "unix";
	finishWrite();
	expect(await saving).toBe(true);
	expect(f.cache.get(uri)).toBe("one\r\ntwo\r\n");
	expect(file.savedEol).toBe("windows");
	expect(file.eol).toBe("unix");
	expect(file.isUnsaved).toBe(true);
});

it("recovers missing legacy EOL metadata from disk before saving", async () => {
	const f = setup();
	const uri = "file:///legacy-crlf.txt";
	f.cache.set(uri, "one\r\ntwo\r\n");
	f.cache.set("file:///cache/legacy-eol", "one\ntwo\n");
	await f.restoreFiles([
		{
			id: "legacy-eol",
			uri,
			filename: "legacy-crlf.txt",
			isUnsaved: false,
		},
	]);
	const [file] = f.manager.files;
	await file.load();

	expect(file.eol).toBe("unix");
	expect(file.savedEol).toBe(null);
	expect(await file.save()).toBe(true);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.cache.get(uri)).toBe("one\r\ntwo\r\n");
	expect(file.eol).toBe("windows");
	expect(file.savedEol).toBe("windows");
	expect(file.isUnsaved).toBe(false);
});

it("delegates EOL-only changes to autosave scheduling", () => {
	const f = setup();
	f.manager.scheduleAutosave = vi.fn();
	const file = new f.EditorFile("autosave-eol.txt", {
		id: "autosave-eol",
		uri: "file:///autosave-eol.txt",
		text: "one\ntwo\n",
		isUnsaved: false,
		render: false,
	});

	file.eol = "windows";
	expect(f.manager.scheduleAutosave).toHaveBeenCalledWith(file);
});

it("preserves an explicit EOL choice while recovering legacy metadata", async () => {
	const f = setup();
	const uri = "file:///legacy-explicit-eol.txt";
	f.cache.set(uri, "one\ntwo\n");
	f.cache.set("file:///cache/legacy-explicit-eol", "one\ntwo\n");
	await f.restoreFiles([
		{
			id: "legacy-explicit-eol",
			uri,
			filename: "legacy-explicit-eol.txt",
			isUnsaved: false,
		},
	]);
	const [file] = f.manager.files;
	await file.load();

	file.eol = "windows";
	expect(await file.save()).toBe(true);
	expect(f.cache.get(uri)).toBe("one\r\ntwo\r\n");
	expect(file.eol).toBe("windows");
	expect(file.savedEol).toBe("windows");
});

it("marks an explicit EOL choice unsaved while legacy metadata is unknown", async () => {
	const f = setup();
	const uri = "file:///legacy-dirty-eol.txt";
	f.cache.set(uri, "one\r\ntwo\r\n");
	f.cache.set("file:///cache/legacy-dirty-eol", "one\ntwo\n");
	await f.restoreFiles([
		{
			id: "legacy-dirty-eol",
			uri,
			filename: "legacy-dirty-eol.txt",
			isUnsaved: false,
		},
	]);
	const [file] = f.manager.files;
	await file.load();

	expect(file.savedEol).toBe(null);
	expect(file.isUnsaved).toBe(false);
	file.eol = "windows";
	expect(file.isUnsaved).toBe(true);
});

it("marks choosing the displayed EOL unsaved while legacy metadata is unknown", async () => {
	const f = setup();
	f.manager.scheduleAutosave = vi.fn();
	const uri = "file:///legacy-same-eol.txt";
	f.cache.set(uri, "one\r\ntwo\r\n");
	f.cache.set("file:///cache/legacy-same-eol", "one\ntwo\n");
	await f.restoreFiles([
		{
			id: "legacy-same-eol",
			uri,
			filename: "legacy-same-eol.txt",
			isUnsaved: false,
		},
	]);
	const [file] = f.manager.files;
	await file.load();

	expect(file.eol).toBe("unix");
	expect(file.savedEol).toBe(null);
	file.eol = "unix";
	expect(file.isUnsaved).toBe(true);
	expect(f.manager.scheduleAutosave).toHaveBeenCalledWith(file);
	expect(await file.save()).toBe(true);
	expect(f.cache.get(uri)).toBe("one\ntwo\n");
	expect(file.savedEol).toBe("unix");
	expect(file.isUnsaved).toBe(false);
});

it("does not adopt a disk EOL after the user changes it during a file check", async () => {
	const f = setup();
	const uri = "file:///check-eol-race.txt";
	f.cache.set(uri, "one\ntwo\n");
	const file = new f.EditorFile("check-eol-race.txt", {
		id: "check-eol-race",
		uri,
		text: "one\ntwo\n",
		isUnsaved: false,
		render: false,
	});
	f.manager.activeFile = file;
	const { default: checkFiles } = loadSourceModule(
		"src/lib/checkFiles.js",
		{
			fileSystem: f.fs,
			"@codemirror/state": { Text },
			"dialogs/alert": vi.fn(),
			"dialogs/confirm": f.confirm,
			"utils/eol": { detectEol },
			"utils/helpers": { getStatMtime: () => null },
		},
		{
			editorManager: f.manager,
			window: { editorManager: f.manager },
			strings: {},
			console: { warn: vi.fn() },
		},
	);
	let finishRead;
	f.read.mockImplementationOnce(async (target) => {
		await new Promise((resolve) => {
			finishRead = resolve;
		});
		return f.cache.get(target);
	});

	const checking = checkFiles();
	await vi.waitFor(() => expect(finishRead).toBeTypeOf("function"));
	file.eol = "windows";
	finishRead();
	await checking;

	expect(file.eol).toBe("windows");
	expect(file.isUnsaved).toBe(true);
});

it("edits a hidden tab's stored text through its session and schedules autosave", async () => {
	const f = setup();
	f.manager.scheduleAutosave = vi.fn();
	f.manager.getFilePane = vi.fn(() => null);
	await f.restoreFiles([
		{ id: "hidden", uri: "file:///local.js", filename: "local.js" },
	]);
	const file = f.manager.files[0];
	f.manager.activeFile = null;
	file.session.setValue("replaced");
	expect(file.session.doc.toString()).toBe("replaced");
	expect(file.isUnsaved).toBe(true);
	expect(f.manager.scheduleAutosave).toHaveBeenCalledWith(file);
});

it("keeps an edit to a tab shown in an unfocused pane and autosaves it", async () => {
	const f = setup();
	f.settings.value.autosave = 1000;
	await f.restoreFiles([
		{ id: "split", uri: "file:///local.js", filename: "local.js" },
	]);
	const file = f.manager.files[0];
	await file.flushCacheWrite();
	const context = vm.createContext({
		EditorView,
		manager: f.manager,
		appSettings: f.settings,
		AUTO_SAVE: f.AUTO_SAVE,
		docSyncTimers: new WeakMap(),
		events: { emit: vi.fn() },
		TIMEOUT_VALUE: 0,
		getActivePane: () => null,
		toggleProblemButton: vi.fn(),
		warnRecoverable: vi.fn(),
		setTimeout,
		clearTimeout,
	});
	// Run the real doc sync listener and autosave of the editor manager.
	vm.runInContext(
		managerBody
			.filter(
				(node) =>
					node.type === "FunctionDeclaration" &&
					[
						"getDocSyncListener",
						"getDocSyncTimers",
						"scheduleAutosave",
					].includes(node.id.name),
			)
			.map((node) => managerSource.slice(node.start, node.end))
			.join("\n"),
		context,
	);
	const view = new EditorView({
		parent: document.body,
		state: EditorState.create({
			doc: file.session.doc,
			extensions: [context.getDocSyncListener()],
		}),
	});
	const pane = { editor: view, activeFile: file, files: [file] };
	view.__editorPane = pane;
	f.manager.activeFile = null;
	f.manager.getFilePane = () => pane;
	f.manager.scheduleAutosave = context.scheduleAutosave;
	const save = vi.spyOn(file, "save");

	file.session.setValue("replaced");
	file.session.insert({ row: 0, column: 0 }, ">");
	await vi.advanceTimersByTimeAsync(0);
	expect(view.state.doc.toString()).toBe(">replaced");
	expect(file.session.doc.toString()).toBe(">replaced");
	expect(file.isUnsaved).toBe(true);

	await vi.advanceTimersByTimeAsync(1000);
	expect(save).toHaveBeenCalledWith(f.AUTO_SAVE);
	expect(f.cache.get("file:///local.js")).toBe(">replaced");

	f.manager.activeFile = file;
	expect(view.state.doc.toString()).toBe(">replaced");
	expect(file.session.doc.eq(view.state.doc)).toBe(true);
	view.destroy();
});

async function restoreOneLineFile(f, options) {
	const uri = "file:///restored-line.txt";
	f.cache.set(uri, "one");
	f.cache.set("file:///cache/restored-line", "one");
	f.stat.mockResolvedValue({ modifiedDate: 1 });
	await f.restoreFiles([
		{
			id: "restored-line",
			uri,
			filename: "restored-line.txt",
			isUnsaved: false,
			docVersion: 0,
			savedVersion: 0,
			eol: "windows",
			savedEol: "windows",
			...options,
		},
	]);
	return f.manager.files[0];
}

async function restoreMixedEolFile(f, options) {
	const uri = "file:///old-mixed.txt";
	f.cache.set(uri, "a\nb\r\nc\n");
	f.cache.set("file:///cache/old-mixed", "a\nb\nc\n");
	f.stat.mockResolvedValue({ modifiedDate: 1 });
	await f.restoreFiles([
		{
			id: "old-mixed",
			uri,
			filename: "old-mixed.txt",
			isUnsaved: false,
			eol: "windows",
			savedEol: "windows",
			...options,
		},
	]);
	return f.manager.files[0];
}

async function restorePluginFile(f, uri = "gh://example/file.js") {
	f.cache.set("file:///cache/plugin-tab", "one\ntwo\n");
	f.stat.mockResolvedValue({ modifiedDate: 2 });
	f.remote.readFile.mockResolvedValue("one\ntwo\n");
	await f.restoreFiles([
		{
			id: "plugin-tab",
			uri,
			filename: "file.js",
			isUnsaved: false,
			docVersion: 0,
			savedVersion: 0,
			savedMtime: 1,
			eol: "windows",
			savedEol: "windows",
		},
	]);
	const [file] = f.manager.files;
	await file.load();
	return file;
}
