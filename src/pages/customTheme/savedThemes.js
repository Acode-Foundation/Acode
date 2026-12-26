import settings from "lib/settings";
import { readTheme } from "theme/themeCode";

/** @returns {import("theme/builder").default[]} Newest first */
export function getSavedThemes() {
	return getStoredThemes()
		.map(readTheme)
		.filter((theme) => theme?.name);
}

/** Saves a copy of the theme, replacing the one with the same name. */
export function saveTheme(theme, name) {
	const { version, ...data } = theme.toJSON();
	return store([{ ...data, name }, ...getThemesExcept(name)]);
}

export function deleteTheme(name) {
	return store(getThemesExcept(name));
}

function getThemesExcept(name) {
	return getStoredThemes().filter((theme) => theme?.name !== name);
}

function getStoredThemes() {
	const { savedThemes } = settings.value;
	return Array.isArray(savedThemes) ? savedThemes : [];
}

function store(savedThemes) {
	return settings.update({ savedThemes }, false);
}
