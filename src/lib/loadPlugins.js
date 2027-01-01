import { loadTerminalManager } from "components/terminal/loader";
import fsOperation from "../fileSystem";
import Url from "../utils/Url";
import fileTypeHandler from "./fileTypeHandler";
import loadPlugin from "./loadPlugin";
import settings from "./settings";

// theme-related keywords for determining theme plugins
const THEME_IDENTIFIERS = new Set([
	"theme",
	"catppuccin",
	"pine",
	"githubdark",
	"radiant",
	"rdtheme",
	"ayumirage",
	"dust",
	"synthwave",
	"dragon",
	"mint",
	"monokai",
	"lumina_code",
	"sweet",
	"moonlight",
	"bluloco",
	"acode.plugin.extra_syntax_highlights",
	"documentsviewer",
]);

export const onPluginLoadCallback = Symbol("onPluginLoadCallback");
export const onPluginsLoadCompleteCallback = Symbol(
	"onPluginsLoadCompleteCallback",
);

export const LOADED_PLUGINS = new Set();
export const BROKEN_PLUGINS = new Map();
const AUTO_DISABLED_PLUGINS = new Set();
const PLUGIN_LOAD_TIMEOUT = 15000;
const PLUGIN_DISABLE_TIMEOUT = 60000;
let pluginDisabledUpdateQueue = Promise.resolve();
/** @type {Set<() => void>} */
const handlerListeners = new Set();
const loadingPlugins = new Set();
/**
 * The plugin that registered each handler, by handler id. A plugin may register
 * a handler before it is ready to use it.
 * @type {Map<string, string | undefined>}
 */
const handlerOwners = new Map();
let initialPluginLoadComplete = false;
const initialPluginLoadWaiters = [];
/**
 * Plugins still loading in the background after PLUGIN_LOAD_TIMEOUT. Each
 * promise resolves when its plugin has finished or is given up on.
 * @type {Map<string, Promise<void>>}
 */
const SLOW_PLUGIN_LOADS = new Map();
let handlerHistoryPending = false;

fileTypeHandler.onRegister = (handlerId) => {
	handlerOwners.set(handlerId, findHandlerOwner(handlerId));
	if (isHandlerReady(handlerId)) notifyHandlerListeners();
};

class PluginLoadTimeoutError extends Error {
	constructor() {
		super("Plugin load timeout");
		this.name = "PluginLoadTimeoutError";
	}
}

export default async function loadPlugins(loadOnlyTheme = false) {
	if (!loadOnlyTheme) {
		initialPluginLoadComplete = false;
	}

	try {
		const plugins = await fsOperation(PLUGIN_DIR).lsDir();
		const results = [];

		if (plugins.length > 0) {
			toast(strings["loading plugins"]);
		}

		let pluginsToLoad = [];
		const currentTheme = settings.value.appTheme;
		const enabledMap = settings.value.pluginsDisabled || {};

		if (loadOnlyTheme) {
			// Only load theme plugins matching current theme
			pluginsToLoad = plugins.filter((pluginDir) => {
				const pluginId = Url.basename(pluginDir.url);
				// Skip already loaded and plugins that were previously marked broken
				return (
					isThemePlugin(pluginId) &&
					!LOADED_PLUGINS.has(pluginId) &&
					enabledMap[pluginId] !== true &&
					!BROKEN_PLUGINS.has(pluginId)
				);
			});
		} else {
			// Load non-theme plugins that aren't loaded yet and are enabled
			pluginsToLoad = plugins.filter((pluginDir) => {
				const pluginId = Url.basename(pluginDir.url);
				// Skip theme plugins, already loaded, disabled or previously marked broken
				return (
					!isThemePlugin(pluginId) &&
					!LOADED_PLUGINS.has(pluginId) &&
					enabledMap[pluginId] !== true &&
					!BROKEN_PLUGINS.has(pluginId)
				);
			});
		}

		if (!loadOnlyTheme && pluginsToLoad.length) {
			// Plugins may use the synchronous terminal APIs, so have them ready.
			await loadTerminalManager().catch((error) => {
				console.error("Failed to load terminal module:", error);
			});
		}

		const loadPromises = pluginsToLoad.map(async (pluginDir) => {
			const pluginId = Url.basename(pluginDir.url);

			if (loadOnlyTheme && currentTheme) {
				const pluginIdLower = pluginId.toLowerCase();
				const currentThemeLower = currentTheme.toLowerCase();
				const matchFound = pluginIdLower.includes(currentThemeLower);
				// Skip if:
				// 1. No match found with current theme AND
				// 2. It's not a theme plugin at all
				if (!matchFound && !isThemePlugin(pluginId)) {
					return;
				}
			}

			try {
				results.push(await loadPluginWithTimeout(pluginId));
			} catch (error) {
				console.error(`Error loading plugin ${pluginId}:`, error);
				results.push(false);
			}
		});

		await Promise.allSettled(loadPromises);
		if (!loadOnlyTheme) {
			handlerHistoryPending = true;
			recordHandlerHistory();
		}

		acode[onPluginsLoadCompleteCallback]();
		return results.filter(Boolean).length;
	} finally {
		if (!loadOnlyTheme) {
			initialPluginLoadComplete = true;
			for (const resolve of initialPluginLoadWaiters.splice(0)) resolve();
		}
	}
}

export function isInitialPluginLoadComplete() {
	return initialPluginLoadComplete;
}

export function waitForInitialPluginLoad() {
	if (initialPluginLoadComplete) return Promise.resolve();
	return new Promise((resolve) => initialPluginLoadWaiters.push(resolve));
}

/**
 * Waits for plugins that startup went on without, until they have loaded or
 * are given up on.
 */
export async function waitForSlowPlugins() {
	await Promise.all(SLOW_PLUGIN_LOADS.values());
}

export async function loadPluginWithTimeout(pluginId, justInstalled = false) {
	const pluginState = { settled: false };
	// It may have loaded before it was disabled or updated.
	LOADED_PLUGINS.delete(pluginId);
	loadingPlugins.add(pluginId);
	const pluginLoadPromise = loadPlugin(pluginId, justInstalled)
		.finally(() => loadingPlugins.delete(pluginId))
		.catch(async (error) => {
			pluginState.settled = true;
			await markPluginBroken(pluginId, error);
			throw error;
		})
		.then(async () => {
			pluginState.settled = true;
			await markPluginLoaded(pluginId, justInstalled);
		});

	try {
		// Let app startup continue if a plugin is slow, but keep loading it in
		// the background so good plugins on slower devices can still recover.
		await Promise.race([
			pluginLoadPromise,
			new Promise((_, rej) =>
				setTimeout(
					() => rej(new PluginLoadTimeoutError()),
					PLUGIN_LOAD_TIMEOUT,
				),
			),
		]);
		return true;
	} catch (error) {
		if (error instanceof PluginLoadTimeoutError) {
			markPluginTimedOut(pluginId, pluginState);
			const finished = () => {
				SLOW_PLUGIN_LOADS.delete(pluginId);
				recordHandlerHistory();
			};
			SLOW_PLUGIN_LOADS.set(
				pluginId,
				Promise.race([
					pluginLoadPromise.then(finished, finished),
					new Promise((resolve) =>
						setTimeout(resolve, PLUGIN_DISABLE_TIMEOUT - PLUGIN_LOAD_TIMEOUT),
					),
				]),
			);
			return false;
		}

		throw error;
	}
}

/**
 * Calls the listener whenever new file handlers may be ready: after a plugin
 * has loaded, or when a loaded plugin registers one.
 * @param {() => void} listener
 */
export function onHandlersReady(listener) {
	handlerListeners.add(listener);
}

/**
 * Whether the plugin that registered this handler has finished loading.
 * @param {string} handlerId
 */
export function isHandlerReady(handlerId) {
	const owner = handlerOwners.get(handlerId);
	return !owner || LOADED_PLUGINS.has(owner);
}

/**
 * Enables an installed plugin and loads it.
 * @param {string} pluginId
 */
export async function enablePlugin(pluginId) {
	await updatePluginDisabled(pluginId, false);
	const isLoaded = await loadPluginWithTimeout(pluginId);
	toast(
		isLoaded
			? strings["plugin_enabled"] || "Plugin enabled"
			: strings["loading plugins"],
	);
}

async function markPluginLoaded(pluginId, justInstalled = false) {
	LOADED_PLUGINS.add(pluginId);
	acode[onPluginLoadCallback](pluginId);
	notifyHandlerListeners();

	// clear broken mark if present
	if (BROKEN_PLUGINS.has(pluginId)) {
		BROKEN_PLUGINS.delete(pluginId);
	}

	if (justInstalled || AUTO_DISABLED_PLUGINS.has(pluginId)) {
		AUTO_DISABLED_PLUGINS.delete(pluginId);
		await updatePluginDisabled(pluginId, false);
	}
}

/**
 * @param {string} handlerId
 * @returns {string | undefined}
 */
function findHandlerOwner(handlerId) {
	const pluginIds = [...loadingPlugins, ...LOADED_PLUGINS];
	if (pluginIds.includes(handlerId)) return handlerId;
	return findCallingPlugin();
}

/**
 * Ids that plugins choose do not have to match the plugin id, and plugins share
 * one API, so the call stack is what tells which plugin's script calls it. If
 * plugins call each other, it is the one nearest the top.
 * @returns {string | undefined} plugin id
 */
export function findCallingPlugin() {
	const { stack } = new Error();
	const callers = [...loadingPlugins, ...LOADED_PLUGINS]
		.map((id) => {
			const $script = document.getElementById(`${id}-mainScript`);
			const position = $script
				? stack.indexOf(new URL(".", $script.src).href)
				: -1;
			return { id, position };
		})
		.filter(({ position }) => position !== -1)
		.sort((a, b) => a.position - b.position);
	return callers[0]?.id;
}

function notifyHandlerListeners() {
	for (const listener of handlerListeners) listener();
}

async function markPluginBroken(pluginId, error) {
	// mark plugin as broken to avoid repeated attempts until user intervenes
	BROKEN_PLUGINS.set(pluginId, {
		error: String(error.message || error),
		timestamp: Date.now(),
	});

	AUTO_DISABLED_PLUGINS.add(pluginId);
	await updatePluginDisabled(pluginId, true);
}

/**
 * Records which extensions plugins handle once the initial load is done and
 * no timed-out plugin is still loading, since it may register a handler late.
 * A plugin that never finishes leaves the history unset, so shared files keep
 * waiting for plugins as before.
 */
function recordHandlerHistory() {
	if (!handlerHistoryPending || SLOW_PLUGIN_LOADS.size) return;
	handlerHistoryPending = false;
	fileTypeHandler.markHandledExtensionsKnown();
}

function markPluginTimedOut(pluginId, pluginState) {
	BROKEN_PLUGINS.set(pluginId, {
		error: "Plugin load timeout",
		timestamp: Date.now(),
	});

	setTimeout(async () => {
		try {
			if (pluginState.settled || LOADED_PLUGINS.has(pluginId)) return;
			await markPluginBroken(pluginId, new Error("Plugin load timeout"));
		} catch (error) {
			console.error(`Failed to disable timed out plugin ${pluginId}:`, error);
			window.log("error", `Failed to disable timed out plugin ${pluginId}:`);
			window.log("error", error);
		}
	}, PLUGIN_DISABLE_TIMEOUT - PLUGIN_LOAD_TIMEOUT);
}

/**
 * Turns a plugin on or off from the next start on.
 * @param {string} pluginId
 * @param {boolean} disabled
 */
export function updatePluginDisabled(pluginId, disabled) {
	const updatePromise = pluginDisabledUpdateQueue
		.catch(() => {})
		.then(async () => {
			const disabledMap = { ...(settings.value.pluginsDisabled || {}) };
			if (!disabled && !(pluginId in disabledMap)) return;
			if (disabledMap[pluginId] === disabled) return;

			if (disabled) {
				disabledMap[pluginId] = true;
			} else {
				delete disabledMap[pluginId];
			}

			await settings.update({ pluginsDisabled: disabledMap }, false);
		});

	pluginDisabledUpdateQueue = updatePromise.catch((error) => {
		console.error("Failed to update plugin disabled state:", error);
		window.log(
			"error",
			`Failed to update plugin (ID: ${pluginId}) disabled state:`,
		);
		window.log("error", error);
	});

	return updatePromise;
}

function isThemePlugin(pluginId) {
	// Convert to lowercase for case-insensitive matching
	const id = pluginId.toLowerCase();
	// Check if any theme identifier is present in the plugin ID
	return Array.from(THEME_IDENTIFIERS).some((theme) => id.includes(theme));
}
