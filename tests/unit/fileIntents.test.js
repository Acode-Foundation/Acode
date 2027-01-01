// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => vi.restoreAllMocks());

function setup({
	pluginHandled = [],
	storage = new Map(),
	setItem = (key, value) => storage.set(key, value),
} = {}) {
	let restored = false,
		pluginsReady = false,
		notifyHandlersReady;
	const extensionOf = (name) => name.split(".").pop();
	const open = vi.fn(async () => {});
	const confirm = vi.fn(async () => false);
	const searchModePlugins = vi.fn(async () => {});
	const toast = vi.fn();
	const releaseTitleLoader = vi.fn();
	const acquireTitleLoader = vi.fn(() => releaseTitleLoader);
	const closePages = vi.fn(async () => true);
	const getTopPage = vi.fn();
	const sidebar = { hide: vi.fn() };
	const actions = new Set();
	const handled = new Set();
	const loadedPlugins = new Set();
	const reportError = vi.fn();
	const browser = vi.fn(async () => {});
	const showPlugin = vi.fn();
	const webLink = loadSourceModule(
		"src/handlers/webLink.js",
		{ "lib/customTab": browser, "pages/plugin": showPlugin },
		{ URL },
	);
	const fileSystem = {
		__esModule: true,
		default: (uri) => ({
			stat: async () => ({ name: uri.split("/").pop() }),
		}),
	};
	const helpers = {
		error(error) {
			this.report(error);
		},
		report: reportError,
		parseJSON: (json) => JSON.parse(json),
	};
	const reportUnopenedFiles = loadSourceModule(
		"src/handlers/reportUnopenedFiles.js",
		{ "dialogs/confirm": confirm },
		{ document, strings },
	);
	const dependencies = {
		fileSystem,
		"components/sidebar": { __esModule: true, default: sidebar },
		"components/toast": toast,
		"lib/actionStack": actions,
		"lib/fileTypeHandler": {
			__esModule: true,
			default: {
				mayHavePluginHandler: (name) =>
					pluginHandled.includes(extensionOf(name)),
				getFileHandler: (name) =>
					handled.has(extensionOf(name)) ? { id: extensionOf(name) } : null,
			},
		},
		"lib/loadPlugins": {
			LOADED_PLUGINS: loadedPlugins,
			isInitialPluginLoadComplete: () => pluginsReady,
			isHandlerReady: (id) => loadedPlugins.has(id),
			onHandlersReady: (listener) => (notifyHandlersReady = listener),
		},
		"lib/languageModeRecommendations": { searchModePlugins },
		"lib/openFile": {
			__esModule: true,
			default: open,
			acquireTitleLoader,
			EXTERNAL_DOCUMENT_PATTERN: /\.(pdf|docx)$/i,
		},
		"utils/closePages": { __esModule: true, default: closePages, getTopPage },
		"utils/helpers": helpers,
		"./reportUnopenedFiles": reportUnopenedFiles,
	};
	dependencies["./documentPlugins"] = loadSourceModule(
		"src/handlers/documentPlugins.js",
		dependencies,
		{ strings },
	);
	const sessionStorage = {
		getItem: (key) =>
			key === "isfilesRestored" ? String(restored) : (storage.get(key) ?? null),
		setItem,
	};
	dependencies["./savedFiles"] = loadSourceModule(
		"src/handlers/savedFiles.js",
		dependencies,
		{ sessionStorage },
	);
	const incomingFiles = loadSourceModule(
		"src/handlers/incomingFiles.js",
		dependencies,
		{
			strings,
			sessionStorage,
			setTimeout,
		},
	);
	const handler = loadSourceModule("src/handlers/intent.js", {
		fileSystem,
		"lib/auth": {},
		"lib/removeAds": {},
		"utils/helpers": helpers,
		"./incomingFiles": { __esModule: true, ...incomingFiles },
		"./webLink": { __esModule: true, default: webLink.default },
	});
	return {
		...incomingFiles,
		...handler,
		storage,
		open,
		confirm,
		searchModePlugins,
		toast,
		acquireTitleLoader,
		releaseTitleLoader,
		closePages,
		getTopPage,
		sidebar,
		actions,
		reportError,
		browser,
		showPlugin,
		handled,
		loadedPlugins,
		ready(files = true, plugins = true) {
			restored = files;
			pluginsReady = plugins;
		},
		loadPlugin(...extensions) {
			for (const extension of extensions) {
				handled.add(extension);
				loadedPlugins.add(extension);
			}
			notifyHandlersReady();
		},
		send(uris, action = "SEND_MULTIPLE", options = undefined) {
			return handler.default(
				{ action: `android.intent.action.${action}`, uris },
				options,
			);
		},
		repeatLaunchIntent(uris) {
			return this.send(uris, "SEND_MULTIPLE", { isLaunch: true });
		},
	};
}

it("restores only the tabs of files that stay readable after a restart", async () => {
	const f = setup();
	f.ready();
	await f.default({
		action: "android.intent.action.SEND_MULTIPLE",
		uris: ["content://docs/lasting", "content://docs/temporary"],
		persistedUris: ["content://docs/lasting"],
	});
	expect(
		f.open.mock.calls.map(([uri, { persistInSession }]) => [
			uri,
			persistInSession,
		]),
	).toEqual([
		["content://docs/lasting", true],
		["content://docs/temporary", false],
	]);
});

it("remembers across a page reload which files stay readable", async () => {
	const storage = new Map();
	await setup({ storage }).default({
		action: "android.intent.action.VIEW",
		uris: ["content://docs/lasting"],
		persistedUris: ["content://docs/lasting"],
	});
	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open).toHaveBeenCalledWith(
		"content://docs/lasting",
		expect.objectContaining({ persistInSession: true }),
	);
});

it("queues cold-start and in-startup batches until both files and plugins are ready", async () => {
	const f = setup();
	await f.send(["content://docs/1"]);
	f.ready(true, false);
	await f.send(["content://docs/2"]);
	await f.processPendingIntents();
	expect(f.open).not.toHaveBeenCalled();
	f.ready(false, true);
	await f.processPendingIntents();
	expect(f.open).not.toHaveBeenCalled();
	f.ready();
	await f.processPendingIntents();
	expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/1",
		"content://docs/2",
	]);
	expect(f.open).toHaveBeenLastCalledWith("content://docs/2", {
		mode: "single",
		render: true,
		persistInSession: false,
		external: true,
	});
});

it.each([
	"http",
	"https",
])("opens %s plugin links without installing or treating them as files", async (scheme) => {
	const f = setup();
	f.ready();
	await f.default({
		action: "android.intent.action.VIEW",
		data: `${scheme}://acode.app/plugin/acode.python`,
		uris: [],
	});
	expect(f.showPlugin).toHaveBeenCalledExactlyOnceWith({
		id: "acode.python",
		install: false,
	});
	expect(f.browser).not.toHaveBeenCalled();
	expect(f.open).not.toHaveBeenCalled();
	expect(f.confirm).not.toHaveBeenCalled();
});

it.each([
	"https://acode.app/login?redirect=%2Fplugin%2Facode.python",
	"http://acode.app/",
	"https://acode.app/plugin/acode.python?callback=app",
	"https://acode.app/plugin/acode.python#reviews",
	"https://acode.app/plugin/acode.python/comments",
	"https://acode.app:8443/plugin/acode.python",
	"https://user:secret@acode.app/plugin/acode.python",
])("preserves website-only navigation for %s", async (url) => {
	const f = setup();
	f.ready();
	await f.default({ action: "android.intent.action.VIEW", data: url });
	expect(f.browser).toHaveBeenCalledExactlyOnceWith(url);
	expect(f.showPlugin).not.toHaveBeenCalled();
	expect(f.open).not.toHaveBeenCalled();
	expect(f.confirm).not.toHaveBeenCalled();
});

it("reports browser failures without retrying as a file or re-opening the app", async () => {
	const f = setup();
	f.ready();
	f.browser.mockRejectedValueOnce(new Error("No browser available"));
	await expect(
		f.default({
			action: "android.intent.action.VIEW",
			data: "https://acode.app/login",
		}),
	).rejects.toThrow("No browser available");
	expect(f.browser).toHaveBeenCalledOnce();
	expect(f.open).not.toHaveBeenCalled();
	expect(f.confirm).not.toHaveBeenCalled();
});

it("serializes warm batches and deduplicates stream/ClipData URIs without losing order", async () => {
	const f = setup();
	f.ready();
	let finish;
	f.open.mockImplementationOnce(
		() =>
			new Promise((resolve) => {
				finish = resolve;
			}),
	);
	const first = f.send([
		"content://docs/1",
		"content://docs/1",
		"file:///second.pdf",
	]);
	const second = f.send(["content://docs/3"], "SEND");
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(1));
	finish();
	await Promise.all([first, second]);
	expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/1",
		"file:///second.pdf",
		"content://docs/3",
	]);
});

it("accepts legacy single streams and VIEW/EDIT data and leaves deep links on their existing route", async () => {
	const f = setup();
	f.ready();
	await f.default({
		action: "android.intent.action.SEND",
		extras: { "android.intent.extra.STREAM": "content://docs/one" },
	});
	for (const action of ["VIEW", "EDIT"])
		await f.default({
			action: `android.intent.action.${action}`,
			data: "content://docs/opaque",
		});
	const link = vi.fn((event) => event.preventDefault());
	f.addIntentHandler(link);
	await f.default({
		action: "android.intent.action.VIEW",
		data: "acode://sample/open/id",
	});
	expect(link).toHaveBeenCalledWith(
		expect.objectContaining({ module: "sample", action: "open", value: "id" }),
	);
	f.removeIntentHandler(link);
	await f.default({
		action: "android.intent.action.VIEW",
		data: "acode://auth/callback",
	});
	await f.default({ action: "android.intent.action.MAIN" });
	expect(f.open).toHaveBeenCalledTimes(3);
	expect(f.confirm).not.toHaveBeenCalled();
});

it("continues after failures, reports them with escaped provider names, then searches a plugin once", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	f.open.mockRejectedValueOnce(needsPlugin("notes.docx"));
	f.open.mockRejectedValueOnce(
		Object.assign(new Error("Provider denied access"), {
			filename: "<img src=x>.txt",
		}),
	);
	await f.send([
		"content://docs/1",
		"content://docs/2",
		"content://docs/3",
		"content://docs/4",
		null,
		5,
		"https://not-a-file.test",
	]);
	expect(f.open).toHaveBeenCalledTimes(4);
	expect(f.confirm).toHaveBeenCalledOnce();
	const [title, message, isHTML, options] = f.confirm.mock.calls[0];
	expect(title).toBe(strings["unable to open file"]);
	expect(message).toContain("&lt;img src=x&gt;.txt");
	expect(message).toContain(strings["invalid shared file"]);
	expect(message).not.toContain("report.pdf");
	expect(isHTML).toBe(true);
	expect(options.hideCancel).toBe(true);
	expect(f.searchModePlugins).toHaveBeenCalledExactlyOnceWith("pdf");
});

it.each([
	["100% complete.PDF", "pdf"],
	["notes?draft $& copy.docx", "docx"],
])("searches plugins for %s and says that it opens afterwards", async (filename, extension) => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin(filename));
	await f.send(["content://docs/1"]);
	expect(f.closePages.mock.invocationCallOrder.at(-1)).toBeLessThan(
		f.searchModePlugins.mock.invocationCallOrder[0],
	);
	expect(f.searchModePlugins).toHaveBeenCalledExactlyOnceWith(extension);
	expect(f.toast.mock.calls[0][0]).toContain(filename);
	expect(f.confirm).not.toHaveBeenCalled();
	expect(f.reportError).not.toHaveBeenCalled();
});

it("keeps the plugin search in front of files that opened with the document", async () => {
	const f = setup();
	await f.send(["content://docs/report.pdf"]);
	await f.send(["content://docs/notes.txt"]);
	f.ready();
	f.actions.add("sidebar");
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledTimes(2);
	expect(f.sidebar.hide.mock.invocationCallOrder[0]).toBeLessThan(
		f.searchModePlugins.mock.invocationCallOrder[0],
	);
});

it("opens the document once any plugin that handles it loads, and only once", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await f.send(["content://docs/1"]);
	f.loadPlugin("epub");
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledOnce();

	f.loadPlugin("pdf");
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
	expect(f.open.mock.calls[1][0]).toBe("content://docs/1");
	await f.processPendingIntents();
	f.loadPlugin("docx");
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledTimes(2);
	expect(f.searchModePlugins).toHaveBeenCalledOnce();
});

it("keeps a document waiting while only another plugin has finished loading", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await f.send(["content://docs/1"]);
	f.handled.add("pdf");
	f.loadPlugin("epub");
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledOnce();

	f.loadPlugin("pdf");
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
});

it("keeps unopened files across a page reload without opening them twice", async () => {
	const storage = new Map();
	const beforeReload = setup({ storage });
	await beforeReload.send(["content://docs/1"]);
	await beforeReload.send(["content://docs/1", "content://docs/2"]);

	const afterReload = setup({ storage });
	// Android repeats the launch intent after a reload.
	await afterReload.send(["content://docs/1"]);
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/1",
		"content://docs/2",
	]);

	const nextReload = setup({ storage });
	nextReload.ready();
	await nextReload.processPendingIntents();
	expect(nextReload.open).not.toHaveBeenCalled();
});

it("does not retry a file that ended the page while it opened", async () => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/huge"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledOnce());

	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open).not.toHaveBeenCalled();
});

it("opens a waiting document after a reload without searching again", async () => {
	const storage = new Map();
	const beforeReload = setup({ storage });
	beforeReload.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	beforeReload.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await beforeReload.send(["content://docs/1"]);

	const afterReload = setup({ storage });
	afterReload.ready();
	afterReload.startPluginGracePeriod();
	await afterReload.processPendingIntents();
	expect(afterReload.open).not.toHaveBeenCalled();
	expect(afterReload.searchModePlugins).not.toHaveBeenCalled();

	afterReload.loadPlugin("pdf");
	await vi.waitFor(() => expect(afterReload.open).toHaveBeenCalledOnce());
	expect(afterReload.open.mock.calls[0][0]).toBe("content://docs/1");
});

it("opens a waiting document whose plugin loaded before the grace period", async () => {
	const storage = new Map();
	const beforeReload = setup({ storage });
	beforeReload.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	beforeReload.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await beforeReload.send(["content://docs/1"]);

	const afterReload = setup({ storage });
	afterReload.handled.add("pdf");
	afterReload.loadedPlugins.add("pdf");
	afterReload.startPluginGracePeriod();
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open).toHaveBeenCalledOnce();
});

it("keeps the rest of a batch when one of its files ends the page", async () => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/huge", "content://docs/2"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledOnce());

	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/2",
	]);
});

it("skips the plugin search when the plugin loads while pages close", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	f.closePages.mockResolvedValueOnce(true);
	f.closePages.mockImplementationOnce(async () => {
		f.loadPlugin("pdf");
		return true;
	});
	await f.send(["content://docs/1"]);
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
	expect(f.searchModePlugins).not.toHaveBeenCalled();
	expect(f.toast).not.toHaveBeenCalled();
});

it("closes pages before opening a file, as a plugin may show it in its own page", async () => {
	const f = setup();
	f.ready();
	await f.send(["content://docs/1"]);
	expect(f.sidebar.hide).not.toHaveBeenCalled();
	f.actions.add("sidebar");
	await f.send(["content://docs/2"]);
	expect(f.sidebar.hide).toHaveBeenCalledOnce();
	expect(f.closePages).toHaveBeenCalledTimes(2);
	for (const [index, order] of f.open.mock.invocationCallOrder.entries())
		expect(f.closePages.mock.invocationCallOrder[index]).toBeLessThan(order);
});

it("leaves the sidebar open when the user declines to open the file", async () => {
	const f = setup();
	f.ready();
	f.actions.add("sidebar");
	f.open.mockResolvedValueOnce(false);
	await f.send(["content://docs/large"]);
	expect(f.sidebar.hide).not.toHaveBeenCalled();
});

it("reports files that need no plugin in an awaited OK-only dialog", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(new Error("Provider denied access"));
	let dismiss;
	f.confirm.mockImplementationOnce(
		() => new Promise((resolve) => (dismiss = resolve)),
	);
	const first = f.send(["content://docs/denied"]);
	const queued = f.send(["content://docs/queued"]);
	await vi.waitFor(() => expect(f.confirm).toHaveBeenCalledOnce());
	const [, message, isHTML, options] = f.confirm.mock.calls[0];
	expect(message).toContain(strings["shared files unavailable"]);
	expect(isHTML).toBe(true);
	expect(options.hideCancel).toBe(true);
	expect(f.open).toHaveBeenCalledOnce();
	dismiss(true);
	await Promise.all([first, queued]);
	expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/denied",
		"content://docs/queued",
	]);
	expect(f.searchModePlugins).not.toHaveBeenCalled();
});

it("continues with later intents when the error dialog or plugin search fails", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(new Error("Provider denied access"));
	f.confirm.mockRejectedValueOnce(new Error("Dialog failed"));
	await Promise.all([
		f.send(["content://docs/denied"]),
		f.send(["content://docs/queued"]),
	]);
	expect(f.reportError).toHaveBeenCalledOnce();

	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	f.searchModePlugins.mockRejectedValueOnce(new Error("Search failed"));
	await expect(f.send(["content://docs/report"])).rejects.toThrow(
		"Search failed",
	);
	await f.send(["content://docs/next"]);
	expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/denied",
		"content://docs/queued",
		"content://docs/report",
		"content://docs/next",
	]);
});

it("opens files no plugin handles after the grace period, holding back the rest until plugins load", async () => {
	vi.useFakeTimers();
	try {
		const f = setup({ pluginHandled: ["epub"] });
		await f.send(["content://docs/notes.txt"]);
		await f.send(["content://docs/book.epub"]);
		await f.send(["content://docs/report.pdf"]);
		await f.send(["content://docs/later.md"]);
		f.ready(true, false);
		f.startPluginGracePeriod();
		await f.processPendingIntents();
		expect(f.open).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1000);
		// The handled extension holds back everything after it, keeping order.
		expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
			"content://docs/notes.txt",
		]);

		f.ready();
		await f.processPendingIntents();
		expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
			"content://docs/notes.txt",
			"content://docs/book.epub",
			"content://docs/report.pdf",
			"content://docs/later.md",
		]);
	} finally {
		vi.useRealTimers();
	}
});

it("searches a plugin for a new document type only once every plugin has loaded", async () => {
	vi.useFakeTimers();
	try {
		const f = setup();
		f.ready(true, false);
		f.startPluginGracePeriod();
		vi.spyOn(console, "error").mockImplementation(() => {});
		f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
		await f.send(["content://docs/report.pdf"]);
		await vi.advanceTimersByTimeAsync(1000);
		expect(f.searchModePlugins).not.toHaveBeenCalled();
		f.ready();
		await f.processPendingIntents();
		expect(f.searchModePlugins).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

it("shows progress while a document waits and opens it as soon as its plugin loads", async () => {
	vi.useFakeTimers();
	try {
		const f = setup({ pluginHandled: ["pdf"] });
		f.ready(true, false);
		f.startPluginGracePeriod();
		await f.send(["content://docs/report.pdf"]);
		await vi.advanceTimersByTimeAsync(1000);
		expect(f.open).not.toHaveBeenCalled();
		await f.send(["content://docs/later.txt"]);
		expect(f.acquireTitleLoader).toHaveBeenCalledOnce();
		expect(f.releaseTitleLoader).not.toHaveBeenCalled();

		f.loadPlugin("pdf");
		await vi.advanceTimersByTimeAsync(0);
		expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
			"content://docs/report.pdf",
			"content://docs/later.txt",
		]);
		expect(f.releaseTitleLoader).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

it("opens a file once when it is shared again while its batch opens", async () => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/1", "content://docs/2"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledOnce());
	void crashed.send(["content://docs/2", "content://docs/3"]);

	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/2",
		"content://docs/3",
	]);
});

it("keeps the rest of a batch when another file arrives meanwhile", async () => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/1", "content://docs/2"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledOnce());
	void crashed.send(["content://docs/3"]);

	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/2",
		"content://docs/3",
	]);
});

it("keeps the rest of a batch when a plugin loads meanwhile", async () => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	crashed.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	crashed.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await crashed.send(["content://docs/report.pdf"]);
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/1", "content://docs/2"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledTimes(2));
	crashed.loadPlugin("pdf");

	const afterReload = setup({ storage });
	afterReload.ready();
	await afterReload.processPendingIntents();
	expect(afterReload.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/2",
		"content://docs/report.pdf",
	]);
});

it.each([
	["iOS", []],
	["Android, which repeats the launch intent", ["content://docs/report.pdf"]],
])("announces a document once if the page reloads before that, on %s", async (platform, repeated) => {
	const storage = new Map();
	const crashed = setup({ storage });
	crashed.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	crashed.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	crashed.open.mockReturnValueOnce(new Promise(() => {}));
	void crashed.send(["content://docs/report.pdf", "content://docs/big.log"]);
	await vi.waitFor(() => expect(crashed.open).toHaveBeenCalledTimes(2));
	expect(crashed.toast).not.toHaveBeenCalled();

	for (const announcements of [1, 0]) {
		const afterReload = setup({ storage });
		afterReload.ready();
		afterReload.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
		if (repeated.length) await afterReload.repeatLaunchIntent(repeated);
		await afterReload.processPendingIntents();
		expect(afterReload.searchModePlugins).toHaveBeenCalledTimes(announcements);
		expect(afterReload.toast).toHaveBeenCalledTimes(announcements);
	}
});

it.each([
	["together", [["content://docs/report.pdf", "content://docs/notes.docx"]]],
	[
		"one by one, as on iOS",
		[["content://docs/report.pdf"], ["content://docs/notes.docx"]],
	],
])("keeps the page in which a plugin shows a file when another file needs a plugin (%s)", async (delivery, deliveries) => {
	const f = setup();
	for (const uris of deliveries) await f.send(uris);
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockImplementationOnce(async () => {
		f.getTopPage.mockReturnValue({});
	});
	f.open.mockRejectedValueOnce(needsPlugin("notes.docx"));
	await f.processPendingIntents();
	expect(f.closePages).toHaveBeenCalledOnce();
	expect(f.searchModePlugins).not.toHaveBeenCalled();
	expect(f.toast.mock.calls[0][0]).toContain("notes.docx");
});

it("names a document once when it is shared again before it is announced", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	let finish;
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	f.open.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	const first = f.send(["content://docs/1", "content://docs/big.log"]);
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
	const again = f.send(["content://docs/1"]);
	finish();
	await Promise.all([first, again]);
	expect(f.open).toHaveBeenCalledTimes(3);
	expect(f.toast.mock.calls[0][0].split("report.pdf")).toHaveLength(2);
});

it("does not open a document a third time when it was shared twice while opening", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	let fail, finish;
	f.open.mockReturnValueOnce(new Promise((resolve, reject) => (fail = reject)));
	f.open.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
	const first = f.send(["content://docs/1"]);
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledOnce());
	const again = f.send(["content://docs/1"]);
	await vi.waitFor(() =>
		expect(f.storage.get("incomingFiles")).toContain("docs/1"),
	);
	fail(needsPlugin("report.pdf"));
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
	expect(f.storage.get("incomingFiles")).not.toContain("docs/1");
	f.loadPlugin("pdf");
	finish();
	await Promise.all([first, again]);
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledTimes(2);
});

it("opens files even when they cannot be remembered", async () => {
	const f = setup({
		setItem() {
			throw new Error("QuotaExceededError");
		},
	});
	f.ready();
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	await f.send(["content://docs/1"]);
	expect(f.open).toHaveBeenCalledOnce();
	expect(warn).toHaveBeenCalled();
	expect(f.reportError).not.toHaveBeenCalled();
});

it("keeps a waiting document waiting when Android repeats the launch intent", async () => {
	const storage = new Map();
	const beforeReload = setup({ storage });
	beforeReload.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	beforeReload.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await beforeReload.send(["content://docs/1"]);

	const afterReload = setup({ storage });
	afterReload.ready();
	afterReload.startPluginGracePeriod();
	await afterReload.repeatLaunchIntent(["content://docs/1"]);
	expect(afterReload.open).not.toHaveBeenCalled();
	expect(afterReload.searchModePlugins).not.toHaveBeenCalled();

	// Sharing it again is a new request.
	afterReload.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await afterReload.send(["content://docs/1"]);
	expect(afterReload.searchModePlugins).toHaveBeenCalledOnce();

	afterReload.loadPlugin("pdf");
	await afterReload.processPendingIntents();
	expect(afterReload.open).toHaveBeenCalledTimes(2);
});

it("opens a waiting document once when it is shared again while its plugin loads", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await f.send(["content://docs/1"]);

	let finish;
	f.open.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
	const sharedAgain = f.send(["content://docs/1"]);
	await vi.waitFor(() => expect(f.open).toHaveBeenCalledTimes(2));
	f.loadPlugin("pdf");
	finish();
	await sharedAgain;
	await f.processPendingIntents();
	expect(f.open).toHaveBeenCalledTimes(2);
});

it("names every document that needs a plugin", async () => {
	const f = setup();
	f.ready();
	f.startPluginGracePeriod();
	vi.spyOn(console, "error").mockImplementation(() => {});
	for (const name of ["contract.pdf", "table.docx", "notes.docx"])
		f.open.mockRejectedValueOnce(needsPlugin(name));
	f.closePages.mockResolvedValueOnce(true);
	f.closePages.mockImplementationOnce(async () => {
		f.loadPlugin("pdf");
		return true;
	});
	await f.send(["content://docs/1", "content://docs/2", "content://docs/3"]);
	expect(f.searchModePlugins).toHaveBeenCalledExactlyOnceWith("docx");
	expect(f.toast.mock.calls[0][0]).toContain("table.docx, notes.docx");
	expect(f.toast.mock.calls[0][0]).not.toContain("contract.pdf");
});

it("only names the document while a page asks something", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.closePages.mockResolvedValue(false);
	f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
	await f.send(["content://docs/1"]);
	expect(f.searchModePlugins).not.toHaveBeenCalled();
	expect(f.toast.mock.calls[0][0]).toContain("report.pdf");
});

it("waits for a plugin that registered its handler but is still loading", async () => {
	vi.useFakeTimers();
	try {
		const f = setup();
		f.ready(true, false);
		f.startPluginGracePeriod();
		f.handled.add("pdf");
		await f.send(["content://docs/report.pdf"]);
		await vi.advanceTimersByTimeAsync(1000);
		expect(f.open).not.toHaveBeenCalled();
		f.loadPlugin("pdf");
		await vi.advanceTimersByTimeAsync(0);
		expect(f.open).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

it("runs again for a file that arrives while the plugin search opens", async () => {
	vi.useFakeTimers();
	try {
		const f = setup();
		f.ready(true, false);
		f.startPluginGracePeriod();
		await vi.advanceTimersByTimeAsync(1000);
		vi.spyOn(console, "error").mockImplementation(() => {});
		f.open.mockRejectedValueOnce(needsPlugin("report.pdf"));
		let finishSearch;
		f.searchModePlugins.mockReturnValueOnce(
			new Promise((resolve) => (finishSearch = resolve)),
		);
		void f.send(["content://docs/unnamed"]);
		await vi.advanceTimersByTimeAsync(0);
		expect(f.searchModePlugins).toHaveBeenCalledOnce();
		void f.send(["content://docs/b.txt"]);
		finishSearch();
		await vi.advanceTimersByTimeAsync(0);
		expect(f.open).toHaveBeenLastCalledWith(
			"content://docs/b.txt",
			expect.anything(),
		);
	} finally {
		vi.useRealTimers();
	}
});

function needsPlugin(filename) {
	return { code: "DOCUMENT_HANDLER_UNAVAILABLE", filename };
}
