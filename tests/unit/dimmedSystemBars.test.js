// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import Hex from "utils/color/hex";
import { afterEach, describe, expect, it } from "vitest";
import loadThemes, { readChannels } from "../helpers/loadThemes";

const PASTELS = ["#9999ff", "#ff99bb", "#87cefa", "#98fb98", "#ffdab9"];
const MASK_STYLES = {
	"src/dialogs/style.scss": /& \+ \.mask \{[^}]*?opacity: ([\d.]+);/,
	"src/components/palette/style.scss": /&~\.mask \{[^}]*?opacity: ([\d.]+);/,
};

describe.each(Object.keys(MASK_STYLES))("system bars behind %s", (file) => {
	it("match the masked header in every built-in theme", () => {
		const { builtInThemes } = loadThemes();
		expect(builtInThemes.length).toBeGreaterThan(20);
		for (const { id, primaryColor } of builtInThemes) {
			const { list, restoreTheme, setUiTheme } = loadThemes({
				appTheme: id,
				hasPro: true,
			});
			list.init();
			const header = list.get(id).primaryColor;
			restoreTheme(true);
			expect(setUiTheme.mock.lastCall[0], id).toBe(
				getMaskedHeader(header, file),
			);
			restoreTheme();
			expect(setUiTheme.mock.lastCall[0], id).toBe(toHex(header));
			if (id !== "system") expect(header).toBe(primaryColor);
		}
	});

	it("match the masked header for pastel custom colors", () => {
		const { ThemeBuilder } = loadThemes();
		const theme = new ThemeBuilder("Custom");
		for (const pastel of PASTELS) {
			theme.primaryColor = pastel;
			expect(theme.darkenedPrimaryColor).toBe(getMaskedHeader(pastel, file));
		}
	});
});

describe("system bars behind a dialog", () => {
	afterEach(() => document.body.classList.remove("loading"));

	it("dim once the splash is gone, if the dialog opened during startup", () => {
		document.body.classList.add("loading");
		const { list, restoreTheme, setUiTheme, normal, dimmed } = openLight();
		restoreTheme(true);
		expect(setUiTheme.mock.lastCall[0]).toBe(normal);

		document.body.classList.remove("loading");
		list.dimSystemBarsAfterSplash();
		expect(setUiTheme.mock.lastCall[0]).toBe(dimmed);

		restoreTheme();
		expect(setUiTheme.mock.lastCall[0]).toBe(normal);
	});

	it("are left alone after the splash when no dialog is open", () => {
		const { list, setUiTheme } = openLight();
		const callCount = setUiTheme.mock.calls.length;
		list.dimSystemBarsAfterSplash();
		expect(setUiTheme).toHaveBeenCalledTimes(callCount);
	});

	it("stay dimmed when the startup retry runs", () => {
		const { restoreTheme, setTimeout, setUiTheme, dimmed } = openLight();
		restoreTheme(true);
		const callCount = setUiTheme.mock.calls.length;
		const [retry] = setTimeout.mock.lastCall;
		retry();

		expect(setUiTheme).toHaveBeenCalledTimes(callCount + 1);
		expect(setUiTheme.mock.lastCall[0]).toBe(dimmed);
	});
});

function openLight() {
	const app = loadThemes({ appTheme: "system", device: { isDark: false } });
	app.list.init();
	const { primaryColor, darkenedPrimaryColor } = app.list.get("system");
	return {
		...app,
		normal: toHex(primaryColor),
		dimmed: toHex(darkenedPrimaryColor),
	};
}

/** What the screen shows where the stylesheet's black mask covers the header. */
function getMaskedHeader(primaryColor, file) {
	const [, opacity] = MASK_STYLES[file].exec(readFileSync(file, "utf8"));
	const channels = readChannels(primaryColor).map((channel) =>
		Math.round(channel * (1 - Number(opacity))),
	);
	return new Hex(...channels, 255).toString();
}

function toHex(color) {
	return new Hex(...readChannels(color), 255).toString();
}
