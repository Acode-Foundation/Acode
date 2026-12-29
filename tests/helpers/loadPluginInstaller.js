import JSZip from "jszip";
import formatDownloadProgress from "../../src/lib/downloadProgress.js";
import InstallPercent from "../../src/lib/installPercent.js";
import { loadSourceModule } from "./loadSourceModule";

const API_BASE = "https://fixture.invalid";

// Loads the real installer, downloader and install state around fake I/O.
export default function loadPluginInstaller({
	platformId = "ios",
	fileSystem,
	confirm = async () => true,
	loadPlugin = () => {},
	isVersionGreater = () => true,
	helpers = {},
	system = {},
	globals = {},
}) {
	const strings = new Proxy(
		{ "plugin needs dependencies": "Needs {plugins}" },
		{ get: (texts, key) => texts[key] ?? key },
	);
	const environment = {
		strings,
		system,
		AbortController,
		Blob,
		window: { log() {} },
		PLUGIN_DIR: "file:///plugins",
		DATA_STORAGE: "file:///",
		device: { uuid: "fixture", version: "18.6" },
		BuildInfo: { packageName: "com.foxdebug.acode" },
		...globals,
	};
	const platform = loadSourceModule(
		"src/lib/platform.js",
		{},
		{ Bridge: { platformId } },
	).default;
	const installHelpers = {
		isCancelled: (error) => error?.code === 0,
		parseJSON(text) {
			try {
				return JSON.parse(text);
			} catch {
				return null;
			}
		},
		...helpers,
	};
	const pluginInstall = loadSourceModule(
		"src/lib/pluginInstall.js",
		{
			"./downloadProgress": formatDownloadProgress,
			"./installPercent": InstallPercent,
		},
		environment,
	);
	const directoryLock = loadSourceModule("src/lib/pluginDirectoryLock.js", {});
	const isPluginInstalled = loadSourceModule(
		"src/lib/isPluginInstalled.js",
		{ fileSystem },
		environment,
	).default;
	const downloadPlugin = loadSourceModule(
		"src/lib/downloadPlugin.js",
		{
			fileSystem,
			"utils/helpers": installHelpers,
			"./config": { API_BASE },
			"./platform": platform,
		},
		environment,
	).default;
	const installPlugin = loadSourceModule(
		"src/lib/installPlugin.js",
		{
			fileSystem,
			"dialogs/alert": () => {},
			"dialogs/confirm": confirm,
			"handlers/purchase": () => [],
			jszip: JSZip,
			"utils/helpers": installHelpers,
			"utils/Url": { join: joinUrl },
			"utils/version": { isVersionGreater },
			"./config": { API_BASE },
			"./downloadPlugin": downloadPlugin,
			"./installNotification": () => {},
			"./installState": {
				new: async () => ({
					exists: () => false,
					isUpdated: async () => true,
					save: async () => {},
					clear: async () => {},
				}),
			},
			"./isPluginInstalled": isPluginInstalled,
			"./loadPlugins": { loadPluginWithTimeout: loadPlugin },
			"./platform": platform,
			"./pluginDirectoryLock": directoryLock,
			"./pluginInstall": pluginInstall,
		},
		environment,
	).default;
	return { installPlugin, ...pluginInstall, ...directoryLock };
}

export function joinUrl(...parts) {
	return parts.reduce(
		(parent, child) =>
			`${parent.replace(/\/$/, "")}/${String(child).replace(/^\/+/, "")}`,
	);
}
