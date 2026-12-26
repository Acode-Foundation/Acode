import { isValidColor } from "utils/color/regex";
import helpers from "utils/helpers";
import ThemeBuilder from "./builder";
import { isDarkColor } from "./contrast";

const SIZE_LIMITS: Record<string, [min: number, max: number]> = {
	popupBorderRadius: [0, 24],
	fileTabWidth: [80, 240],
};

/** Turns a theme into text that can be shared and pasted back. */
export function stringifyThemeCode(theme: ThemeBuilder): string {
	return JSON.stringify(serializeTheme(theme), null, 2);
}

/** The theme's data in the form that readTheme() takes. */
export function serializeTheme(theme: ThemeBuilder) {
	const { version, ...data } = theme.toJSON();
	const { preferredEditorTheme, preferredTerminalTheme } = theme;
	return { ...data, preferredEditorTheme, preferredTerminalTheme };
}

/** @returns null when the text isn't a theme. */
export function parseThemeCode(text: string): ThemeBuilder | null {
	// Chat apps and keyboards turn straight quotes into curly ones.
	return readTheme(helpers.parseJSON(text.replace(/[“”]/g, '"')));
}

/**
 * Builds a theme from shared or stored data. Values end up in a stylesheet, so
 * anything that isn't a plain color or size is dropped.
 * @returns null when there are no colors in the data.
 */
export function readTheme(data: unknown): ThemeBuilder | null {
	if (!data || typeof data !== "object") return null;
	const values = data as Record<string, unknown>;
	const theme = new ThemeBuilder(readText(values.name));
	const { name, type, version, ...defaults } = theme.toJSON();
	const colors: Record<string, string> = {};
	const sizes: Record<string, string> = {};

	for (const key of Object.keys(defaults)) {
		const value = values[key];
		if (typeof value !== "string") continue;
		if (key in SIZE_LIMITS) {
			const size = clampSize(key, value);
			if (size) sizes[key] = size;
		} else if (isValidColor(value.trim())) {
			colors[key] = value.trim();
		}
	}
	if (!Object.keys(colors).length) return null;

	Object.assign(theme, colors, sizes);
	theme.type = isDarkColor(theme.secondaryColor) ? "dark" : "light";
	theme.preferredEditorTheme = readText(values.preferredEditorTheme) || null;
	theme.preferredTerminalTheme =
		readText(values.preferredTerminalTheme) || null;
	return theme;
}

export function getSizeLimits(key: string): [min: number, max: number] {
	return SIZE_LIMITS[key];
}

function readText(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function clampSize(key: string, value: string): string | null {
	const size = /^(\d{1,3})px$/.exec(value.trim());
	if (!size) return null;
	const [min, max] = SIZE_LIMITS[key];
	return `${Math.min(max, Math.max(min, Number(size[1])))}px`;
}
