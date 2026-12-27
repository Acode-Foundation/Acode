import Color from "utils/color";
import Hsl from "utils/color/hsl";
import type ThemeBuilder from "./builder";

export const WHITE = "rgb(255, 255, 255)";
export const MINIMUM_CONTRAST = 3;
const COMFORTABLE_CONTRAST = 4.5;

/** Text colors and the color each of them is shown on. */
const READABLE_ON = {
	primaryTextColor: "primaryColor",
	secondaryTextColor: "secondaryColor",
	linkTextColor: "secondaryColor",
	errorTextColor: "secondaryColor",
	successTextColor: "secondaryColor",
	activeTextColor: "activeColor",
	buttonTextColor: "buttonBackgroundColor",
	popupTextColor: "popupBackgroundColor",
	popupActiveColor: "popupBackgroundColor",
	popupIconColor: "popupBackgroundColor",
	dangerTextColor: "dangerColor",
} as const;

type TextColorKey = keyof typeof READABLE_ON;

export function isDarkColor(color: string): boolean {
	return getContrast(color, WHITE) >= getContrast(color, "rgb(0, 0, 0)");
}

/** Lists the text colors that are hard to read on their background. */
export function getUnreadableColors(theme: ThemeBuilder): TextColorKey[] {
	return (Object.keys(READABLE_ON) as TextColorKey[]).filter(
		(key) =>
			getContrast(theme[key], theme[READABLE_ON[key]]) < MINIMUM_CONTRAST,
	);
}

export function fixUnreadableColors(theme: ThemeBuilder): void {
	for (const key of getUnreadableColors(theme)) {
		theme[key] = makeReadable(theme[key], theme[READABLE_ON[key]]);
	}
}

export function isSameColor(first: string, second: string): boolean {
	return Color(first).hex.toString() === Color(second).hex.toString();
}

/** WCAG contrast ratio, from 1 to 21. Transparency is ignored. */
export function getContrast(first: string, second: string): number {
	const [darker, lighter] = [getLuminance(first), getLuminance(second)].sort(
		(a, b) => a - b,
	);
	return (lighter + 0.05) / (darker + 0.05);
}

export function makeReadable(color: string, background: string): string {
	const step = isDarkColor(background) ? 0.03 : -0.03;
	let readable = color;
	while (getContrast(readable, background) < COMFORTABLE_CONTRAST) {
		const next = shiftLightness(readable, step);
		if (next === readable) break;
		readable = next;
	}
	return readable;
}

export function shiftLightness(color: string, amount: number): string {
	const { h, s, l } = toHsl(color);
	const lightness = Math.min(1, Math.max(0, l + amount));
	return new Hsl(h, s, lightness).rgb.toString(false);
}

export function toHsl(color: string): Hsl {
	return Color(color).hsl;
}

function getLuminance(color: string): number {
	const { r, g, b } = Color(color).rgb;
	const [red, green, blue] = [r, g, b].map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
