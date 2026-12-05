import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	fsOperation: vi.fn(),
	loadPlugin: vi.fn(),
	settings: { value: { appTheme: "", pluginsDisabled: {} } },
}));

vi.mock("fileSystem", () => ({ default: mocks.fsOperation }));
vi.mock("lib/loadPlugin", () => ({ default: mocks.loadPlugin }));
vi.mock("lib/settings", () => ({ default: mocks.settings }));
vi.mock("utils/Url", () => ({
	default: { basename: (url) => String(url).split("/").at(-1) },
}));

import {
	isInitialPluginLoadComplete,
	isPluginLoading,
	LOADED_PLUGINS,
	default as loadPlugins,
	onPluginLoadCallback,
	onPluginLoadFailedCallback,
	onPluginsLoadCompleteCallback,
} from "lib/loadPlugins";
import PluginWaiters, {
	pluginLoadError,
	waitForPlugin,
} from "lib/pluginWaiters";

describe("plugin-load waiter integration", () => {
	beforeEach(() => {
		mocks.fsOperation.mockReset();
		mocks.loadPlugin.mockReset();
		globalThis.PLUGIN_DIR = "plugins/";
	});

	function useWaiters(waiters) {
		globalThis.acode = {
			waitForPlugin(pluginId) {
				return waitForPlugin(waiters, pluginId, {
					isLoaded: (id) => LOADED_PLUGINS.has(id),
					isInitialPluginLoadComplete,
					isPluginLoading,
				});
			},
			[onPluginLoadCallback](pluginId) {
				waiters.resolve(pluginId, true);
			},
			[onPluginLoadFailedCallback](pluginId, error) {
				waiters.reject(pluginId, error);
			},
			[onPluginsLoadCompleteCallback](filter) {
				waiters.rejectAll(pluginLoadError, filter);
			},
		};
	}

	it("does not reject regular plugin waiters after a theme-only pass", async () => {
		globalThis.strings = { "loading plugins": "Loading plugins" };
		globalThis.toast = vi.fn();
		const waiters = new PluginWaiters();
		useWaiters(waiters);
		let settled = false;
		const pending = globalThis.acode.waitForPlugin("regular-example").then(
			(value) => {
				settled = true;
				return value;
			},
			(error) => {
				settled = true;
				return error;
			},
		);
		const lsDir = vi
			.fn()
			.mockResolvedValue([
				{ url: "plugins/theme-example" },
				{ url: "plugins/regular-example" },
			]);
		mocks.fsOperation.mockReturnValue({ lsDir });
		mocks.loadPlugin.mockResolvedValue(undefined);

		await expect(loadPlugins(true)).resolves.toBe(1);
		expect(isInitialPluginLoadComplete()).toBe(false);
		expect(settled).toBe(false);
		await loadPlugins();
		expect(isInitialPluginLoadComplete()).toBe(true);
		await expect(pending).resolves.toBe(true);
		expect(mocks.loadPlugin).toHaveBeenCalledTimes(2);
		expect(lsDir).toHaveBeenCalledTimes(2);
	});

	it("settles existing waiters when plugin discovery fails", async () => {
		const waiters = new PluginWaiters();
		const pending = waiters.waitFor("example");
		useWaiters(waiters);
		mocks.fsOperation.mockReturnValue({
			lsDir: vi
				.fn()
				.mockRejectedValue(new Error("plugin directory unavailable")),
		});

		await expect(loadPlugins()).rejects.toThrow("plugin directory unavailable");
		expect(isInitialPluginLoadComplete()).toBe(true);
		await expect(pending).rejects.toThrow("Plugin 'example' failed to load.");
		await expect(
			globalThis.acode.waitForPlugin("not-installed"),
		).rejects.toThrow("Plugin 'not-installed' failed to load.");
	});

	it("keeps waiters pending through a timed-out background load", async () => {
		vi.useFakeTimers();
		globalThis.strings = { "loading plugins": "Loading plugins" };
		globalThis.toast = vi.fn();
		const waiters = new PluginWaiters();
		useWaiters(waiters);
		let finishLoading;
		mocks.loadPlugin.mockImplementation(
			() => new Promise((resolve) => (finishLoading = resolve)),
		);
		mocks.fsOperation.mockReturnValue({
			lsDir: vi.fn().mockResolvedValue([{ url: "plugins/slow-example" }]),
		});
		let waiterSettled = false;
		const loading = loadPlugins();
		const pending = globalThis.acode
			.waitForPlugin("slow-example")
			.then((value) => {
				waiterSettled = true;
				return value;
			});
		await vi.advanceTimersByTimeAsync(15_000);
		await expect(loading).resolves.toBe(0);
		expect(waiterSettled).toBe(false);

		finishLoading();
		await expect(pending).resolves.toBe(true);
		vi.clearAllTimers();
		vi.useRealTimers();
	});
});
