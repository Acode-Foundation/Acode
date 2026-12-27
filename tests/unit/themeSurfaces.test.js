// @vitest-environment happy-dom
import { PAGE_OPACITY } from "theme/glass";
import { expect, it } from "vitest";
import loadThemes, { readChannels } from "../helpers/loadThemes";

const OPAQUE = /^rgb\(\d+, \d+, \d+\)$/;
const READABLE_CONTRAST = 4.5;

it("keeps pages solid, so stacked pages never show through each other", () => {
	for (const theme of loadThemes().builtInThemes) {
		expect(theme.primaryColor, theme.name).toMatch(OPAQUE);
		expect(theme.secondaryColor, theme.name).toMatch(OPAQUE);
		expect(theme.popupBackgroundColor, theme.name).toMatch(OPAQUE);
	}
});

it("tints glass with the colors of its solid fallback", () => {
	const glassThemes = loadThemes().builtInThemes.filter(
		(theme) => theme.glassTint,
	);

	expect(glassThemes.map((theme) => theme.id)).toEqual(["glass", "glass dark"]);
	for (const theme of glassThemes) {
		expect(`rgb(${theme.glassTint.page})`).toBe(theme.secondaryColor);
		expect(`rgb(${theme.glassTint.floating})`).toBe(theme.popupBackgroundColor);
	}
});

it("keeps links and errors on glass readable over any editor", () => {
	const { builtInThemes } = loadThemes();
	for (const theme of builtInThemes.filter(({ glassTint }) => glassTint)) {
		for (const editor of ["rgb(0, 0, 0)", "rgb(255, 255, 255)"]) {
			const page = seeThroughPage(theme, editor);
			for (const color of [theme.linkTextColor, theme.errorTextColor]) {
				expect(
					getContrast(readChannels(color), page),
					`${theme.name}: ${color} over ${editor}`,
				).toBeGreaterThan(READABLE_CONTRAST);
			}
		}
	}
});

it("updates glass when the device changes how transparent it is", () => {
	const { glass, list, restoreTheme, setUiTheme } = loadThemes({
		appTheme: "glass",
		hasPro: true,
	});
	list.init();
	restoreTheme(true);
	const dimmedBars = setUiTheme.mock.lastCall;
	const $style = document.querySelector("style#app-theme");
	expect($style.textContent).not.toContain("--glass-color");

	glass.default.mockReturnValue(":root {--glass-color: white;}");
	const [updateGlass] = glass.onTransparencyChange.mock.lastCall;
	updateGlass();

	expect($style.textContent).toContain("--glass-color: white;");
	expect(setUiTheme.mock.lastCall).toBe(dimmedBars);
});

function seeThroughPage({ glassTint, secondaryColor }, editor) {
	const behind = readChannels(editor).map((channel) =>
		applyFilters(channel, glassTint.backdropFilter),
	);
	return readChannels(secondaryColor).map(
		(channel, index) =>
			channel * PAGE_OPACITY + behind[index] * (1 - PAGE_OPACITY),
	);
}

/** Shades of gray only, since `saturate()` and `blur()` don't change those. */
function applyFilters(channel, filters) {
	return [...filters.matchAll(/(contrast|brightness)\(([\d.]+)\)/g)].reduce(
		(value, [, name, amount]) => {
			const middle = name === "contrast" ? 127.5 : 0;
			const result = (value - middle) * Number(amount) + middle;
			return Math.min(255, Math.max(0, result));
		},
		channel,
	);
}

function getContrast(first, second) {
	const [dark, light] = [first, second].map(getLuminance).sort((a, b) => a - b);
	return (light + 0.05) / (dark + 0.05);
}

function getLuminance(channels) {
	const [red, green, blue] = channels.map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}
