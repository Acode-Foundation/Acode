// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => vi.restoreAllMocks());

function setup({ pluginHandled = [] } = {}) {
	let restored = false,
		pluginsReady = false;
	const open = vi.fn(async () => {});
	const confirm = vi.fn(async () => false);
	const searchModePlugins = vi.fn(async () => {});
	const exec = vi.fn();
	const reportError = vi.fn();
	const browser = vi.fn(async () => {});
	const showPlugin = vi.fn();
	const webLink = loadSourceModule(
		"src/handlers/webLink.js",
		{ "lib/customTab": browser, "pages/plugin": showPlugin },
		{ URL },
	);
	const handler = loadSourceModule(
		"src/handlers/intent.js",
		{
			fileSystem: {
				__esModule: true,
				default: (uri) => ({
					stat: async () => ({ name: uri.split("/").pop() }),
				}),
			},
			"lib/auth": {},
			"lib/config": {},
			"lib/removeAds": {},
			"lib/fileTypeHandler": {
				__esModule: true,
				default: {
					mayHavePluginHandler: (name) =>
						pluginHandled.includes(name.split(".").pop()),
				},
			},
			"lib/openFile": {
				__esModule: true,
				default: open,
				EXTERNAL_DOCUMENT_PATTERN: /\.(pdf|docx)$/i,
			},
			"lib/loadPlugins": { isInitialPluginLoadComplete: () => pluginsReady },
			"dialogs/confirm": confirm,
			"lib/languageModeRecommendations": { searchModePlugins },
			"utils/helpers": { error: reportError },
			"./webLink": { __esModule: true, default: webLink.default },
		},
		{
			document,
			strings,
			acode: { exec },
			sessionStorage: { getItem: () => String(restored) },
			setTimeout,
		},
	);
	return {
		...handler,
		open,
		confirm,
		searchModePlugins,
		exec,
		reportError,
		browser,
		showPlugin,
		ready(files = true, plugins = true) {
			restored = files;
			pluginsReady = plugins;
		},
		send(uris, action = "SEND_MULTIPLE") {
			return handler.default({
				action: `android.intent.action.${action}`,
				uris,
			});
		},
	};
}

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
	expect(f.open).toHaveBeenCalledTimes(1);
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

it("continues after failures and offers a plugin search for the document once per batch, escaping provider names", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce({
		code: "DOCUMENT_HANDLER_UNAVAILABLE",
		filename: "<img src=x>.pdf",
	});
	f.open.mockRejectedValueOnce(new Error("Provider denied access"));
	f.confirm.mockResolvedValueOnce(true);
	await f.send([
		"content://docs/1",
		"content://docs/2",
		"content://docs/3",
		null,
		5,
		"https://not-a-file.test",
	]);
	expect(f.open).toHaveBeenCalledTimes(3);
	expect(f.confirm).toHaveBeenCalledOnce();
	const [title, message, isHTML, options] = f.confirm.mock.calls[0];
	expect(title).toBe(strings["unable to open file"]);
	expect(message).toContain(strings["document plugin required"]);
	expect(message).toContain("&lt;img src=x&gt;.pdf");
	expect(message).toContain("content://docs/2");
	expect(isHTML).toBe(true);
	expect(options.confirmText).toBe(strings["search plugins"]);
	expect(f.searchModePlugins).toHaveBeenCalledWith("pdf");
	expect(f.exec).not.toHaveBeenCalled();
});

it.each([
	["100% complete.PDF", "pdf"],
	["notes?draft.docx", "docx"],
])("searches plugins by the extension of %s without decoding it", async (filename, extension) => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce({
		code: "DOCUMENT_HANDLER_UNAVAILABLE",
		filename,
	});
	f.confirm.mockResolvedValueOnce(true);
	await f.send(["content://docs/1"]);
	expect(f.searchModePlugins).toHaveBeenCalledWith(extension);
	expect(f.reportError).not.toHaveBeenCalled();
	expect(f.exec).not.toHaveBeenCalled();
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

it.each([
	"cancel",
	"reject",
])("continues queued and later intents when the error dialog ends with %s", async (outcome) => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce({
		code: "DOCUMENT_HANDLER_UNAVAILABLE",
		filename: "missing.docx",
	});
	f.confirm.mockImplementationOnce(async () => {
		if (outcome === "reject") throw Error("Dialog failed");
		return false;
	});
	await Promise.all([
		f.send(["content://docs/missing"]),
		f.send(["content://docs/queued"]),
	]);
	await f.send(["content://docs/next"]);
	expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
		"content://docs/missing",
		"content://docs/queued",
		"content://docs/next",
	]);
	expect(f.reportError).toHaveBeenCalledTimes(outcome === "reject" ? 1 : 0);
	expect(f.searchModePlugins).not.toHaveBeenCalled();
	expect(f.exec).not.toHaveBeenCalled();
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

it("keeps waiting for plugins when a document needs a plugin handler", async () => {
	vi.useFakeTimers();
	try {
		const f = setup();
		f.ready(true, false);
		f.startPluginGracePeriod();
		await f.send(["content://docs/report.pdf"]);
		await vi.advanceTimersByTimeAsync(1000);
		expect(f.open).not.toHaveBeenCalled();

		f.ready();
		await f.processPendingIntents();
		expect(f.open.mock.calls.map(([uri]) => uri)).toEqual([
			"content://docs/report.pdf",
		]);
	} finally {
		vi.useRealTimers();
	}
});
