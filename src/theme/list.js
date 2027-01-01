import { getTerminalSettings } from "components/terminal/terminalDefaults";
import fonts from "lib/fonts";
import settings from "lib/settings";
import { isDeviceDarkTheme } from "lib/systemConfiguration";
import { updateActiveTerminals } from "settings/terminalSettings";
import color from "utils/color";
import ThemeBuilder from "./builder";
import getGlassStyles, { onTransparencyChange } from "./glass";
import themes, { updateSystemTheme } from "./preInstalled";

/** Free and never changes, unlike System, whose colors follow the device. */
const FALLBACK_THEME = "dark";

/** @type {Map<string, ThemeBuilder>} */
const appThemes = new Map();
let themeApplied = false;
let firstTime = true;
let systemBarRetry;
let systemBarsDimmed = false;

const darkModeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
let systemThemeWatcherActive = false;

function init() {
	themes.forEach((theme) => add(theme));
	updateSystemThemeWatcher(settings.value.appTheme);
	settings.on("update:appTheme", updateSystemThemeWatcher);
	onTransparencyChange(() => renderStyles(resolve(settings.value.appTheme)));
}

/**
 * @typedef {object} Theme
 * @property {string} id
 * @property {string} name
 * @property {string} type
 * @property {string} version
 * @property {string} primaryColor
 */

/**
 * Returns a list of all themes
 * @returns {Theme[]}
 */
function list() {
	// Nothing keeps System up to date while another theme is in use.
	updateSystemTheme(isDeviceDarkTheme(), false);
	return Array.from(appThemes.keys()).map((name) => {
		const { id, type, primaryColor, version } = appThemes.get(name);
		return {
			id,
			type,
			version,
			primaryColor,
			name: name.capitalize(),
		};
	});
}

/**
 *
 * @param {string} name
 * @returns {ThemeBuilder}
 */
function get(name) {
	return appThemes.get(name.toLowerCase());
}

/**
 * Gets the theme to use for a saved id, which may no longer exist.
 * @param {string} id
 * @returns {ThemeBuilder}
 */
function resolve(id) {
	return (DOES_SUPPORT_THEME && get(id)) || get(FALLBACK_THEME);
}

/**
 *
 * @param {ThemeBuilder} theme
 * @returns
 */
function add(theme) {
	if (!(theme instanceof ThemeBuilder)) return;
	if (appThemes.has(theme.id)) return;

	appThemes.set(theme.id, theme);

	const { appTheme } = settings.value;

	if (theme.matches(appTheme)) {
		if (appTheme !== "system") {
			apply(appTheme);
		} else {
			updateSystemTheme(isDeviceDarkTheme());
			themeApplied = true;
		}
	}
}

/**
 * Apply a theme
 * @param {string} id The name of the theme to apply
 * @param {boolean} init Whether or not this is the first time the theme is being applied
 */
export async function apply(id, init) {
	const theme = resolve(id);
	if (theme.id === "system") {
		// Refresh the mutable System theme before reading its preferred editor
		// and terminal themes. Do not re-enter apply() while appTheme is being
		// updated below.
		updateSystemTheme(isDeviceDarkTheme(), false);
	}

	themeApplied = true;
	const update = {
		appTheme: theme.id,
	};

	if (theme.id === "custom") {
		update.customTheme = theme.toJSON();
	}

	if (init && theme.preferredEditorTheme) {
		update.editorTheme = theme.preferredEditorTheme;
		if (editorManager != null && editorManager.editor != null) {
			editorManager.editor.setTheme(theme.preferredEditorTheme);
		}
	}

	if (init && theme.preferredFont) {
		update.editorFont = theme.preferredFont;
		fonts.setFont(theme.preferredFont);
	}

	if (init && theme.preferredTerminalTheme) {
		// update() ignores settings that were never saved, such as these before
		// the first terminal is opened.
		settings.value.terminalSettings = {
			...getTerminalSettings(),
			theme: theme.preferredTerminalTheme,
		};
		if (editorManager != null) {
			updateActiveTerminals("theme", theme.preferredTerminalTheme);
		}
	}

	settings.update(update, false);

	render(theme);
}

/** Show the app theme from the settings without saving them. */
export function refresh() {
	themeApplied = true;
	render(resolve(settings.value.appTheme));
}

/** @param {ThemeBuilder} theme */
function render(theme) {
	// The splash follows the device for System, which may have changed by then.
	localStorage.__primary_color =
		theme.id === "system" ? "" : theme.primaryColor;
	document.body.setAttribute("theme-type", theme.type);
	// Shows until the page repaints after growing, such as when the keyboard
	// closes. The splash sets it inline, so the theme styles can't replace it.
	document.documentElement.style.backgroundColor = theme.primaryColor;
	renderStyles(theme);

	clearTimeout(systemBarRetry);
	updateSystemBars(theme);

	if (firstTime) {
		// Retry at startup only if no newer theme has replaced this one.
		systemBarRetry = setTimeout(() => updateSystemBars(theme), 1000);
		firstTime = false;
	}
}

/**
 * Match the status bar and navigation bar to a dialog's mask over the page.
 * @param {boolean} dimmed
 */
export function dimSystemBars(dimmed) {
	systemBarsDimmed = dimmed;
	// The splash covers dialogs, so the bars dim once it is gone.
	if (dimmed && isSplashVisible()) return;
	updateSystemBars(resolve(settings.value.appTheme));
}

/** Dim the bars for a dialog that opened behind the splash. */
export function dimSystemBarsAfterSplash() {
	if (systemBarsDimmed) dimSystemBars(true);
}

/** @param {ThemeBuilder} theme */
function updateSystemBars(theme) {
	const barColor =
		systemBarsDimmed && !isSplashVisible()
			? getDimmedPrimaryColor(theme)
			: theme.primaryColor;
	system.setUiTheme(color(barColor).hex.toString(), theme.toJSON("hex"));
}

function isSplashVisible() {
	return document.body.classList.contains("loading");
}

/** @param {ThemeBuilder} theme */
function getDimmedPrimaryColor(theme) {
	if (
		!theme.darkenedPrimaryColor ||
		theme.darkenedPrimaryColor === theme.primaryColor
	) {
		theme.darkenPrimaryColor();
	}
	return theme.darkenedPrimaryColor;
}

/** @param {ThemeBuilder} theme */
function renderStyles(theme) {
	const $style = document.head.get("style#app-theme") ?? (
		<style id="app-theme"></style>
	);
	$style.textContent = theme.css + getGlassStyles(theme.glassTint);
	document.head.append($style);
}

/**
 * Update a theme
 * @param {ThemeBuilder} theme
 */
export function update(theme) {
	if (!(theme instanceof ThemeBuilder)) return;
	// Settings load before init() adds the built-in themes.
	const oldTheme = get(theme.id) ?? themes.find(({ id }) => id === theme.id);
	if (!oldTheme) {
		add(theme);
		return;
	}
	// Saved colors must not decide whether a theme needs Pro.
	const { version, ...values } = theme.toJSON();
	Object.assign(oldTheme, values);
}

function syncSystemTheme(event, applyTheme = true) {
	if (settings.value.appTheme.toLowerCase() !== "system") return;
	const isDark = event ? event.matches : darkModeMediaQuery.matches;
	updateSystemTheme(isDark, applyTheme);
}

function startSystemThemeWatcher() {
	if (systemThemeWatcherActive) return;
	systemThemeWatcherActive = true;
	if (typeof darkModeMediaQuery.addEventListener === "function") {
		darkModeMediaQuery.addEventListener("change", syncSystemTheme);
	} else {
		darkModeMediaQuery.addListener(syncSystemTheme);
	}
}

function stopSystemThemeWatcher() {
	if (!systemThemeWatcherActive) return;
	systemThemeWatcherActive = false;
	if (typeof darkModeMediaQuery.removeEventListener === "function") {
		darkModeMediaQuery.removeEventListener("change", syncSystemTheme);
	} else {
		darkModeMediaQuery.removeListener(syncSystemTheme);
	}
}

/**
 * Start or stop syncing the app theme with the OS color scheme
 * @param {string} theme
 */
export function updateSystemThemeWatcher(theme) {
	if (String(theme).toLowerCase() === "system") {
		startSystemThemeWatcher();
		// Starting the watcher happens from the appTheme update listener. Applying
		// the theme here would update appTheme again before the first settings
		// update is saved, causing unbounded synchronous recursion.
		syncSystemTheme(undefined, false);
		return;
	}
	stopSystemThemeWatcher();
}

export default {
	get applied() {
		return themeApplied;
	},
	init,
	list,
	get,
	resolve,
	add,
	apply,
	refresh,
	dimSystemBars,
	dimSystemBarsAfterSplash,
	update,
	updateSystemThemeWatcher,
};
