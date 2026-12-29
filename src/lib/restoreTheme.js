import themes from "theme/list";

let count = 0;

/**
 * Restores the theme or darkens the status bar and navigation bar
 * Used when dialogs are opened which has mask that darkens the background
 * @param {boolean} darken Whether to darken the status bar and navigation bar
 * @returns
 */
export default function restoreTheme(darken = false) {
	if (!count && !darken) return;
	count += darken ? 1 : -1;
	if (darken !== !!count) return;
	themes.dimSystemBars(darken);
}
