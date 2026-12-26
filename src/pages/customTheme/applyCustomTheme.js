import { getThemeById } from "cm/themes";
import TerminalThemeManager from "components/terminal/terminalThemeManager";
import settings from "lib/settings";
import { updateActiveTerminals } from "settings/terminalSettings";
import { isDarkColor } from "theme/contrast";
import themes from "theme/list";
import { getSystemEditorTheme } from "theme/preInstalled";

/**
 * Saves the theme as the custom one and shows it
 * @param {import("theme/builder").default} theme
 * @param {boolean} matchEditor Also switch editor and terminal themes that clash
 */
export default async function applyCustomTheme(theme, matchEditor) {
	themes.update(theme);
	if (matchEditor) await matchEditorAndTerminal(theme);
	await themes.apply("custom");
}

async function matchEditorAndTerminal(theme) {
	const editorTheme = getMatchingEditorTheme(theme);
	const terminalTheme = getTerminalTheme(theme);
	// themes.apply() writes the settings file right after this.
	await settings.update(
		{
			editorTheme,
			terminalSettings: {
				...settings.value.terminalSettings,
				theme: terminalTheme,
			},
		},
		false,
		false,
	);
	editorManager?.editor?.setTheme(editorTheme);
	if (editorManager) updateActiveTerminals("theme", terminalTheme);
}

/** The current editor theme, or another one when it clashes with the app theme. */
export function getMatchingEditorTheme({ type, preferredEditorTheme }) {
	if (getThemeById(preferredEditorTheme)) return preferredEditorTheme;
	const isDark = type === "dark";
	const current = settings.value.editorTheme;
	if (getThemeById(current)?.isDark === isDark) return current;
	return getSystemEditorTheme(isDark);
}

function getTerminalTheme({ type, preferredTerminalTheme }) {
	if (TerminalThemeManager.getThemeNames().includes(preferredTerminalTheme)) {
		return preferredTerminalTheme;
	}
	const current = settings.value.terminalSettings?.theme;
	const { background } = TerminalThemeManager.getTheme(current);
	return isDarkColor(background) === (type === "dark") ? current : type;
}
