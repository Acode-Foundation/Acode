// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => vi.restoreAllMocks());

function setup({ pluginHandled = [] } = {}) {
	let restored = false,
		pluginsReady = false;
	const open = vi.fn(async () => {});
	const select = vi.fn(async () => "close");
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
			"lib/startAd": {},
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
			"dialogs/select": select,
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
		select,
		exec,
		reportError,
		browser,
		showPlugin,
		handleWebLink: webLink.default,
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
	expect(f.select).not.toHaveBeenCalled();
});

it.each([
	"https://acode.app/login?redirect=%2Fplugin%2Facode.python",
	"http://acode.app/",
	"https://acode.app/plugin/acode.python?callback=app",
	"https://acode.app/plugin/acode.python#reviews",
	"https://acode.app/plugin/acode.python/comments",
])("preserves website-only navigation for %s", async (url) => {
	const f = setup();
	f.ready();
	await f.default({ action: "android.intent.action.VIEW", data: url });
	expect(f.browser).toHaveBeenCalledExactlyOnceWith(url);
	expect(f.showPlugin).not.toHaveBeenCalled();
	expect(f.open).not.toHaveBeenCalled();
	expect(f.select).not.toHaveBeenCalled();
});

it.each([
	"https://acode.app.evil.example/plugin/acode.python",
	"https://acode.app@evil.example/plugin/acode.python",
	"https://user:secret@acode.app/plugin/acode.python",
	"https://acode.app:8443/plugin/acode.python",
	"javascript:alert(1)",
	"content://documents/note.txt",
	"acode://plugin/install/acode.python",
	"not a URL",
	null,
])("does not route an unrelated or unsafe URL as a website link: %s", async (url) => {
	const f = setup();
	expect(await f.handleWebLink(url)).toBe(false);
	expect(f.browser).not.toHaveBeenCalled();
	expect(f.showPlugin).not.toHaveBeenCalled();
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
	expect(f.select).not.toHaveBeenCalled();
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
	expect(f.select).not.toHaveBeenCalled();
});

it("continues after failures and offers Plugins once per batch, escaping provider names", async () => {
	const f = setup();
	f.ready();
	vi.spyOn(console, "error").mockImplementation(() => {});
	f.open.mockRejectedValueOnce({
		code: "DOCUMENT_HANDLER_UNAVAILABLE",
		filename: "<img src=x>.pdf",
	});
	f.open.mockRejectedValueOnce(new Error("Provider denied access"));
	f.select.mockResolvedValueOnce("plugins");
	await f.send([
		"content://docs/1",
		"content://docs/2",
		"content://docs/3",
		null,
		5,
		"https://not-a-file.test",
	]);
	expect(f.open).toHaveBeenCalledTimes(3);
	expect(f.select).toHaveBeenCalledOnce();
	const items = f.select.mock.calls[0][1];
	expect(items[0].text).toContain("&lt;img src=x&gt;.pdf");
	expect(items[0].text).toContain("content://docs/2");
	expect(items.map((item) => item.value)).toEqual([
		undefined,
		"plugins",
		"close",
	]);
	expect(f.exec).toHaveBeenCalledWith("open", "plugins");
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
	f.select.mockImplementationOnce((_title, _items, options) => {
		if (outcome === "reject") return Promise.reject(Error("Dialog failed"));
		options.onCancel();
		return new Promise(() => {});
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
