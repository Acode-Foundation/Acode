// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { joinUrl } from "../helpers/loadPluginInstaller";
import { loadSourceModule } from "../helpers/loadSourceModule";

it("deletes the files and the install state, then unloads the plugin", async () => {
	const { uninstallPlugin, deleted, unmountPlugin } = setup();
	document.head.innerHTML = '<script id="a.plugin-mainScript"></script>';
	await uninstallPlugin("a.plugin");
	expect(deleted.sort()).toEqual(["file:///plugins/a.plugin", "state"]);
	expect(document.getElementById("a.plugin-mainScript")).toBeNull();
	expect(unmountPlugin).toHaveBeenCalledWith("a.plugin");
});

it("keeps the plugin loaded when its files can't be deleted", async () => {
	const { uninstallPlugin, unmountPlugin } = setup({
		deleteFiles: async () => {
			throw new Error("busy");
		},
	});
	await expect(uninstallPlugin("a.plugin")).rejects.toThrow("busy");
	expect(unmountPlugin).not.toHaveBeenCalled();
});

it("waits for an install that uses the plugin's files", async () => {
	const { uninstallPlugin, deleted, lockPluginDirectory } = setup();
	const unlock = await lockPluginDirectory("a.plugin");
	const uninstalled = uninstallPlugin("a.plugin");
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(deleted).toEqual([]);
	unlock();
	await uninstalled;
	expect(deleted).toHaveLength(2);
	(await lockPluginDirectory("a.plugin"))();
});

it("names the plugin in the confirmation, whatever it contains", async () => {
	const { confirmUninstall, confirm } = setup();
	expect(await confirmUninstall("Cash $& more")).toBe(true);
	expect(confirm.mock.calls[0][1]).toBe("Uninstall 'Cash $& more'?");
});

function setup({ deleteFiles } = {}) {
	const deleted = [];
	const unmountPlugin = vi.fn();
	const confirm = vi.fn(async () => true);
	const directoryLock = loadSourceModule("src/lib/pluginDirectoryLock.js", {});
	const module = loadSourceModule(
		"src/lib/uninstallPlugin.js",
		{
			fileSystem: (url) => ({
				delete: deleteFiles ?? (async () => deleted.push(url)),
			}),
			"dialogs/confirm": confirm,
			"utils/Url": { join: joinUrl },
			"./installState": {
				new: async () => ({
					storeUrl: "state",
					delete: async (url) => deleted.push(url),
				}),
			},
			"./pluginDirectoryLock": directoryLock,
		},
		{
			document,
			PLUGIN_DIR: "file:///plugins",
			acode: { unmountPlugin },
			strings: {
				uninstall: "Uninstall",
				"uninstall plugin confirmation": "Uninstall '{name}'?",
			},
		},
	);
	return {
		uninstallPlugin: module.default,
		confirmUninstall: module.confirmUninstall,
		confirm,
		deleted,
		unmountPlugin,
		lockPluginDirectory: directoryLock.lockPluginDirectory,
	};
}
