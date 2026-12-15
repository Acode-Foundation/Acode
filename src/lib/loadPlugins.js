import fsOperation from "../fileSystem";
import Url from "../utils/Url";
import fileTypeHandler from "./fileTypeHandler";
import loadPlugin from "./loadPlugin";
import { pendingSwaps } from "./pluginStorage";
import { isPreinstalled, readState, withPluginLock } from "./preinstall/state";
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
let initialPluginLoadComplete = false;
const initialPluginLoadWaiters = [];
/** Plugins still loading in the background after PLUGIN_LOAD_TIMEOUT. */
const SLOW_PLUGIN_LOADS = new Set();
let handlerHistoryPending = false;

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
		const plugins = (await fsOperation(PLUGIN_DIR).lsDir()).filter(
			(entry) => !pendingSwaps.has(Url.basename(entry.url)),
		);
		const results = [];

		// The early theme scan can run before a pending receipt is recovered.
		const hasManualPlugins = plugins.some((plugin) => {
			const state = readState(Url.basename(plugin.url));
			return !state || state.phase === "manual";
		});
		if (hasManualPlugins) {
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

export async function loadPluginWithTimeout(
	pluginId,
	justInstalled = false,
	initialPin,
) {
	const pluginState = { settled: false };
	const state = isPreinstalled(pluginId) && readState(pluginId);
	const pin =
		initialPin ||
		((state?.phase === "activating" || state?.staged) &&
			__PREINSTALLED_PLUGINS__.find((release) => release.id === pluginId));
	// The editor's soft timeout must not release ownership of a pending install.
	const activation = pin
		? withPluginLock(pluginId, async () => {
				const { activateDefault } = await import("./preinstall/storage");
				return activateDefault(pin, () => loadCandidate(pluginId, false));
			})
		: loadPlugin(pluginId, justInstalled);
	const pluginLoadPromise = activation
		.catch(async (error) => {
			pluginState.settled = true;
			if (!pin) await markPluginBroken(pluginId, error);
			throw error;
		})
		.then(async (loaded) => {
			pluginState.settled = true;
			if (loaded !== false) await markPluginLoaded(pluginId, justInstalled);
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
			if (!pin) markPluginTimedOut(pluginId, pluginState);
			SLOW_PLUGIN_LOADS.add(pluginId);
			const finished = () => {
				SLOW_PLUGIN_LOADS.delete(pluginId);
				recordHandlerHistory();
			};
			pluginLoadPromise.then(finished, finished);
			return false;
		}

		throw error;
	}
}

// Staged installs must settle before committing, including slow initializers.
export async function loadCandidate(pluginId, justInstalled) {
	const controller = new AbortController();
	let timer;
	try {
		await Promise.race([
			loadPlugin(pluginId, justInstalled, controller.signal),
			new Promise((resolve, reject) => {
				timer = setTimeout(() => {
					controller.abort();
					reject(new PluginLoadTimeoutError());
				}, PLUGIN_DISABLE_TIMEOUT);
			}),
		]);
	} catch (error) {
		document.getElementById(`${pluginId}-mainScript`)?.remove();
		await acode.unmountPlugin(pluginId);
		throw error;
	} finally {
		clearTimeout(timer);
	}
}

export async function markPluginLoaded(pluginId, justInstalled = false) {
	LOADED_PLUGINS.add(pluginId);
	acode[onPluginLoadCallback](pluginId);

	// clear broken mark if present
	if (BROKEN_PLUGINS.has(pluginId)) {
		BROKEN_PLUGINS.delete(pluginId);
	}

	if (justInstalled || AUTO_DISABLED_PLUGINS.has(pluginId)) {
		AUTO_DISABLED_PLUGINS.delete(pluginId);
		await updatePluginDisabled(pluginId, false);
	}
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

function updatePluginDisabled(pluginId, disabled) {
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
