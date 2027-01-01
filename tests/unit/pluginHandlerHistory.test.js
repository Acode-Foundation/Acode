import { afterEach, beforeEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/**
 * @param {Record<string, number | string | null>} plugins load time in ms per plugin,
 * or null for one that never finishes and "broken" for one that fails
 */
function setup(plugins, pluginsDisabled = {}) {
	const markHandledExtensionsKnown = vi.fn();
	const fileTypeHandler = { markHandledExtensionsKnown };
	const loadTerminalManager = vi.fn(async () => {});
	const toast = vi.fn();
	const settings = {
		value: { appTheme: "dark", pluginsDisabled },
		update: vi.fn(async (changes) => Object.assign(settings.value, changes)),
	};
	const module = loadSourceModule(
		"src/lib/loadPlugins.js",
		{
			"components/terminal/loader": { __esModule: true, loadTerminalManager },
			"../fileSystem": {
				__esModule: true,
				default: () => ({
					lsDir: async () => Object.keys(plugins).map((id) => ({ url: id })),
				}),
			},
			"../utils/Url": {
				__esModule: true,
				default: { basename: (url) => url },
			},
			"./fileTypeHandler": {
				__esModule: true,
				default: fileTypeHandler,
			},
			"./loadPlugin": {
				__esModule: true,
				default: (id) =>
					new Promise((resolve, reject) => {
						if (plugins[id] === "broken") reject(new Error("Broken plugin"));
						else if (plugins[id] !== null) setTimeout(resolve, plugins[id]);
					}),
			},
			"./settings": {
				__esModule: true,
				default: settings,
			},
		},
		{
			setTimeout,
			// Every acode hook used by the loader is a no-op here.
			acode: new Proxy({}, { get: () => () => {} }),
			toast,
			strings,
			PLUGIN_DIR: "plugins",
			window: { log: () => {} },
			URL,
			document: {
				getElementById: (id) => ({
					src: getScriptUrl(id.replace("-mainScript", "")),
				}),
			},
		},
	);
	return {
		loadPlugins: module.default,
		enablePlugin: module.enablePlugin,
		loadPluginWithTimeout: module.loadPluginWithTimeout,
		waitForSlowPlugins: module.waitForSlowPlugins,
		callFrom: (...pluginIds) =>
			pluginIds.reduceRight(
				(call, pluginId) => () => runPluginScript(pluginId, call),
				() => module.findCallingPlugin(),
			)(),
		isHandlerReady: module.isHandlerReady,
		onHandlersReady: module.onHandlersReady,
		registerHandler: (id, pluginId = id) =>
			runPluginScript(pluginId, () => fileTypeHandler.onRegister(id)),
		settings,
		toast,
		markHandledExtensionsKnown,
		loadTerminalManager,
	};
}

/** Calls back from a script whose URL appears in the call stack, like a plugin's. */
function runPluginScript(pluginId, callback) {
	return new Function(
		"callback",
		`return callback();\n//# sourceURL=${getScriptUrl(pluginId)}`,
	)(callback);
}

function getScriptUrl(pluginId) {
	return `https://localhost/plugins/${pluginId}/main.js`;
}

it("records handler history once every plugin has loaded", async () => {
	const f = setup({ fast: 100, other: 300 });
	const loading = f.loadPlugins();
	await vi.advanceTimersByTimeAsync(300);
	await loading;
	expect(f.markHandledExtensionsKnown).toHaveBeenCalledOnce();
});

it("waits for a plugin that outlives the load timeout before recording", async () => {
	const f = setup({ fast: 100, slow: 20000 });
	const loading = f.loadPlugins();
	await vi.advanceTimersByTimeAsync(15000);
	await loading;
	// Startup moved on, but the slow plugin may still register a handler.
	expect(f.markHandledExtensionsKnown).not.toHaveBeenCalled();

	await vi.advanceTimersByTimeAsync(5000);
	expect(f.markHandledExtensionsKnown).toHaveBeenCalledOnce();
});

it("leaves the history unset while a plugin never finishes loading", async () => {
	const f = setup({ fast: 100, stuck: null });
	const loading = f.loadPlugins();
	await vi.advanceTimersByTimeAsync(15000);
	await loading;
	await vi.advanceTimersByTimeAsync(120000);
	expect(f.markHandledExtensionsKnown).not.toHaveBeenCalled();
});

it("loads the terminal module only when there are plugins to load", async () => {
	const withoutPlugins = setup({});
	await withoutPlugins.loadPlugins();
	expect(withoutPlugins.loadTerminalManager).not.toHaveBeenCalled();

	const withPlugin = setup({ fast: 100 });
	const loading = withPlugin.loadPlugins();
	await vi.advanceTimersByTimeAsync(100);
	await loading;
	expect(withPlugin.loadTerminalManager).toHaveBeenCalledOnce();
});

it("enables a plugin and announces it once it has loaded", async () => {
	const f = setup({ docs: 100 }, { docs: true, other: true });
	const listener = vi.fn();
	f.onHandlersReady(listener);
	const enabling = f.enablePlugin("docs");
	await vi.advanceTimersByTimeAsync(99);
	expect(listener).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	await enabling;
	expect(listener).toHaveBeenCalledOnce();
	expect(f.toast).toHaveBeenCalledExactlyOnceWith(strings["plugin_enabled"]);
	expect(f.settings.value.pluginsDisabled).toEqual({ other: true });
});

it("announces a handler that a loaded plugin registers late", async () => {
	const f = setup({ docs: 100, stuck: null });
	const listener = vi.fn();
	f.onHandlersReady(listener);
	f.registerHandler("theme");
	expect(listener).toHaveBeenCalledOnce();

	void f.loadPluginWithTimeout("stuck");
	const loading = f.loadPluginWithTimeout("docs");
	f.registerHandler("docs");
	f.registerHandler("other-id", "docs");
	expect(listener).toHaveBeenCalledOnce();
	await vi.advanceTimersByTimeAsync(100);
	await loading;
	expect(listener).toHaveBeenCalledTimes(2);
	f.registerHandler("docs");
	expect(listener).toHaveBeenCalledTimes(3);
});

it("does not announce the handler of a plugin that fails to load", async () => {
	const f = setup({ broken: "broken" });
	vi.spyOn(console, "error").mockImplementation(() => {});
	const listener = vi.fn();
	f.onHandlersReady(listener);
	const loading = f.loadPluginWithTimeout("broken");
	f.registerHandler("broken");
	await expect(loading).rejects.toThrow("Broken plugin");
	expect(listener).not.toHaveBeenCalled();
});

it("waits for a plugin that loads again before announcing its handler", async () => {
	const f = setup({ docs: 100 });
	const firstLoad = f.loadPluginWithTimeout("docs");
	await vi.advanceTimersByTimeAsync(100);
	await firstLoad;
	const listener = vi.fn();
	f.onHandlersReady(listener);
	const enabling = f.enablePlugin("docs");
	await vi.advanceTimersByTimeAsync(50);
	f.registerHandler("docs");
	expect(listener).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(50);
	await enabling;
	expect(listener).toHaveBeenCalledOnce();
});

it("says when an enabled plugin is still loading", async () => {
	const f = setup({ slow: 20000 }, { slow: true });
	const enabling = f.enablePlugin("slow");
	await vi.advanceTimersByTimeAsync(15000);
	await enabling;
	expect(f.toast).toHaveBeenCalledExactlyOnceWith(strings["loading plugins"]);
});

it.each([
	["its plugin id", "docs"],
	["another id", "viewer.pdf"],
])("treats a handler with %s as ready only once its own plugin has loaded", async (description, handlerId) => {
	const f = setup({ docs: 300, other: 100 });
	const loadingDocs = f.loadPluginWithTimeout("docs");
	f.registerHandler(handlerId, "docs");
	const loadingOther = f.loadPluginWithTimeout("other");
	await vi.advanceTimersByTimeAsync(100);
	await loadingOther;
	expect(f.isHandlerReady(handlerId)).toBe(false);
	await vi.advanceTimersByTimeAsync(200);
	await loadingDocs;
	expect(f.isHandlerReady(handlerId)).toBe(true);
});

it("never treats the handler of a plugin that failed to load as ready", async () => {
	const f = setup({ broken: "broken", other: 100 });
	vi.spyOn(console, "error").mockImplementation(() => {});
	const loading = f.loadPluginWithTimeout("broken");
	f.registerHandler("viewer.pdf", "broken");
	await expect(loading).rejects.toThrow("Broken plugin");
	const loadingOther = f.loadPluginWithTimeout("other");
	await vi.advanceTimersByTimeAsync(100);
	await loadingOther;
	expect(f.isHandlerReady("viewer.pdf")).toBe(false);
});

it.each([
	["fails", "broken"],
	["never finishes", null],
])("announces a loaded plugin's handler while another plugin loads and %s", async (description, otherLoad) => {
	const f = setup({ docs: 100, other: otherLoad });
	vi.spyOn(console, "error").mockImplementation(() => {});
	const loadingDocs = f.loadPluginWithTimeout("docs");
	await vi.advanceTimersByTimeAsync(100);
	await loadingDocs;
	const listener = vi.fn();
	f.onHandlersReady(listener);
	const loadingOther = f.loadPluginWithTimeout("other").catch(() => {});
	f.registerHandler("viewer.pdf", "docs");
	expect(listener).toHaveBeenCalledOnce();
	await vi.advanceTimersByTimeAsync(15000);
	await loadingOther;
	expect(f.isHandlerReady("viewer.pdf")).toBe(true);
});

it.each([
	["has loaded", 20000, 20000],
	["is given up on", null, 60000],
])("waits for a slow plugin until it %s", async (description, loadTime, end) => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const f = setup({ slow: loadTime });
	const loading = f.loadPlugins();
	await vi.advanceTimersByTimeAsync(15000);
	await loading;
	const finished = vi.fn();
	f.waitForSlowPlugins().then(finished);
	await vi.advanceTimersByTimeAsync(end - 15001);
	expect(finished).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(finished).toHaveBeenCalledOnce();
});

it("tells which plugin calls an API", async () => {
	const f = setup({ first: 1, second: 1 });
	const loading = f.loadPlugins();
	expect(f.callFrom("missing")).toBeUndefined();
	await vi.advanceTimersByTimeAsync(1);
	await loading;
	expect(f.callFrom("second")).toBe("second");
	expect(f.callFrom("first")).toBe("first");
	expect(f.callFrom("first", "second")).toBe("second");
	expect(f.callFrom("second", "first")).toBe("first");
});
