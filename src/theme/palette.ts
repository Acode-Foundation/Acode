import Color from "utils/color";
import Hsl from "utils/color/hsl";
import Rgb from "utils/color/rgb";
import type ThemeBuilder from "./builder";
import {
	getContrast,
	isDarkColor,
	isSameColor,
	MINIMUM_CONTRAST,
	makeReadable,
	shiftLightness,
	toHsl,
	WHITE,
} from "./contrast";

type ThemeColorKey = Exclude<
	Extract<keyof ThemeBuilder, `${string}Color`>,
	"darkenPrimaryColor"
>;

const BLACK = "rgb(17, 17, 17)";

/** Sets one color. The page background also decides if the theme is dark. */
export function setColor(
	theme: ThemeBuilder,
	key: ThemeColorKey,
	value: string,
): void {
	theme[key] = value;
	setType(theme, isDarkColor(theme.secondaryColor));
}

/** Recolors everything that follows the accent and leaves the surfaces alone. */
export function applyAccent(theme: ThemeBuilder, accent: string): void {
	const tintedBars = hasTintedBars(theme);
	const textOnAccent = getTextOn(accent);
	theme.activeColor = accent;
	theme.activeTextColor = textOnAccent;
	theme.activeIconColor = withAlpha(accent, 0.25);
	theme.buttonBackgroundColor = accent;
	theme.buttonTextColor = textOnAccent;
	theme.buttonActiveColor = shiftLightness(accent, -0.08);
	theme.linkTextColor = makeReadable(accent, theme.secondaryColor);
	theme.popupActiveColor = makeReadable(accent, theme.popupBackgroundColor);
	if (tintedBars) tintBars(theme);
}

/** Recolors the surfaces, and the text on them, around one background color. */
export function applyBackground(theme: ThemeBuilder, background: string): void {
	const tintedBars = hasTintedBars(theme);
	const surfaces = getSurfaces(background);
	const { dark, text } = surfaces;
	setType(theme, dark);
	theme.primaryColor = surfaces.primary;
	theme.primaryTextColor = text;
	theme.secondaryColor = surfaces.secondary;
	theme.secondaryTextColor = text;
	theme.popupBackgroundColor = surfaces.popup;
	theme.popupTextColor = text;
	theme.popupIconColor = text;
	theme.popupBorderColor = withAlpha(text, 0.1);
	theme.borderColor = withAlpha(text, 0.16);
	theme.scrollbarColor = withAlpha(text, 0.2);
	theme.boxShadowColor = dark ? "rgba(0, 0, 0, 0.4)" : "rgba(0, 0, 0, 0.12)";
	theme.errorTextColor = makeReadable(
		dark ? "rgb(255, 185, 92)" : "rgb(180, 70, 10)",
		surfaces.secondary,
	);
	theme.successTextColor = makeReadable(
		dark ? "rgb(74, 200, 110)" : "rgb(22, 128, 44)",
		surfaces.secondary,
	);
	theme.dangerColor = dark ? "rgb(220, 38, 38)" : "rgb(200, 30, 30)";
	theme.dangerTextColor = WHITE;
	theme.linkTextColor = makeReadable(theme.activeColor, surfaces.secondary);
	theme.popupActiveColor = makeReadable(theme.activeColor, surfaces.popup);
	if (tintedBars) tintBars(theme);
}

/** Switches between light and dark while keeping the background's hue. */
export function applyMode(theme: ThemeBuilder, type: "light" | "dark"): void {
	const { h, s } = toHsl(theme.secondaryColor);
	const background =
		type === "dark"
			? new Hsl(h, Math.min(s, 0.3), 0.12)
			: new Hsl(h, Math.min(s, 0.6), 0.98);
	applyBackground(theme, background.rgb.toString(false));
}

/** Copies another theme's colors and the editor and terminal themes it suits. */
export function copyTheme(target: ThemeBuilder, source: ThemeBuilder): void {
	const { name, version, ...colors } = source.toJSON();
	Object.assign(target, colors);
	// Some built-in themes look light but are registered as dark.
	target.type = isDarkColor(target.secondaryColor) ? "dark" : "light";
	target.preferredEditorTheme = source.preferredEditorTheme;
	target.preferredTerminalTheme = source.preferredTerminalTheme;
}

export function hasBackground(
	theme: ThemeBuilder,
	background: string,
): boolean {
	return isSameColor(theme.secondaryColor, getSurfaces(background).secondary);
}

/** The color applyBackground() would need to make the current page. */
export function getBackground(theme: ThemeBuilder): string {
	return hasBackground(theme, theme.primaryColor)
		? theme.primaryColor
		: getPlainBarColor(theme);
}

export function hasTintedBars(theme: ThemeBuilder): boolean {
	return isSameColor(theme.primaryColor, getBarColor(theme.activeColor));
}

/** Colors the header and sidebar with the accent, or like the page again. */
export function setTintedBars(theme: ThemeBuilder, tinted: boolean): void {
	if (tinted) {
		tintBars(theme);
		return;
	}
	theme.primaryColor = getPlainBarColor(theme);
	theme.primaryTextColor = getTextOn(theme.primaryColor);
}

export function applyRandomColors(theme: ThemeBuilder): void {
	const dark = isDarkColor(theme.secondaryColor);
	const hue = Math.random();
	const accent = new Hsl(
		hue,
		0.6 + Math.random() * 0.3,
		dark ? 0.62 : 0.42,
	).rgb.toString();
	const backgroundHue = Math.random() < 0.5 ? hue : (hue + 0.5) % 1;
	const background = new Hsl(
		backgroundHue,
		0.08 + Math.random() * 0.2,
		dark ? 0.1 : 0.98,
	).rgb.toString();
	applyAccent(theme, accent);
	applyBackground(theme, background);
}

function setType(theme: ThemeBuilder, dark: boolean): void {
	const type = dark ? "dark" : "light";
	if (theme.type === type) return;
	theme.type = type;
	theme.preferredEditorTheme = null;
	theme.preferredTerminalTheme = null;
}

function getSurfaces(background: string) {
	const dark = isDarkColor(background);
	const { h, s } = toHsl(background);
	return {
		dark,
		primary: background,
		secondary: shiftLightness(background, dark ? 0.035 : -0.02),
		popup: shiftLightness(background, dark ? 0.06 : 0.02),
		text: makeReadable(
			new Hsl(h, Math.min(s, 0.2), dark ? 0.93 : 0.14).rgb.toString(false),
			background,
		),
	};
}

function getPlainBarColor({ secondaryColor, type }: ThemeBuilder): string {
	return shiftLightness(secondaryColor, type === "dark" ? -0.035 : 0.02);
}

function tintBars(theme: ThemeBuilder): void {
	theme.primaryColor = getBarColor(theme.activeColor);
	theme.primaryTextColor = getTextOn(theme.primaryColor);
}

/** Deeper than the accent, so the active tab still stands out on the bar. */
function getBarColor(accent: string): string {
	const { h, s, l } = toHsl(accent);
	return new Hsl(h, s, Math.min(l * 0.55, 0.3)).rgb.toString(false);
}

function getTextOn(background: string): string {
	return getContrast(WHITE, background) >= MINIMUM_CONTRAST ? WHITE : BLACK;
}

function withAlpha(color: string, alpha: number): string {
	const { r, g, b } = Color(color).rgb;
	return new Rgb(r, g, b, alpha).toString();
}
