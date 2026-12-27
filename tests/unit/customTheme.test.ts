import Hex from "utils/color/hex";
import Hsl from "utils/color/hsl";
import Rgb from "utils/color/rgb";
import { beforeEach, describe, expect, it, vi } from "vitest";

// utils/color reads colors back from a canvas, which the test DOM doesn't draw.
vi.mock("utils/color", () => ({ default: createColor }));
vi.mock("utils/helpers", () => ({ default: { parseJSON } }));

import ThemeDraft from "pages/customTheme/themeDraft";
import ThemeBuilder from "theme/builder";
import {
	fixUnreadableColors,
	getContrast,
	getUnreadableColors,
} from "theme/contrast";
import {
	applyAccent,
	applyBackground,
	applyMode,
	applyRandomColors,
	copyTheme,
	getBackground,
	hasBackground,
	hasTintedBars,
	setColor,
	setTintedBars,
} from "theme/palette";
import { parseThemeCode, stringifyThemeCode } from "theme/themeCode";

let theme: ThemeBuilder;

beforeEach(() => {
	theme = new ThemeBuilder("Custom");
	applyAccent(theme, "#3b82f6");
	applyBackground(theme, "#181a1d");
});

describe("palette", () => {
	it("keeps text readable for every accent, background and header style", () => {
		for (const accent of ["#000000", "#ffffff", "#f59e0b", "#a855f7"]) {
			for (const background of ["#000000", "#ffffff", "#808080", "#0f172a"]) {
				for (const tinted of [false, true]) {
					applyAccent(theme, accent);
					applyBackground(theme, background);
					setTintedBars(theme, tinted);
					expect(getUnreadableColors(theme)).toEqual([]);
				}
			}
		}
	});

	it("derives the type from the background", () => {
		expect(theme.type).toBe("dark");
		applyBackground(theme, "#fbf4e8");
		expect(theme.type).toBe("light");
		expect(hasBackground(theme, "#fbf4e8")).toBe(true);
		applyMode(theme, "dark");
		expect(theme.type).toBe("dark");
	});

	it("keeps the page when its own background is picked again", () => {
		for (const background of ["#000000", "#202020", "#ffffff", "#eef4fd"]) {
			applyBackground(theme, background);
			expect(getBackground(theme)).toBe(background);
			setTintedBars(theme, true);
			const { secondaryColor } = theme;
			applyBackground(theme, getBackground(theme));
			expect(hasBackground(theme, background)).toBe(true);
			expect(theme.secondaryColor).toBe(secondaryColor);
			setTintedBars(theme, false);
		}
	});

	it("changes the accent without touching the page", () => {
		const { secondaryColor, secondaryTextColor } = theme;
		applyAccent(theme, "#ef4444");
		expect(theme.buttonBackgroundColor).toBe("#ef4444");
		expect(theme).toMatchObject({ secondaryColor, secondaryTextColor });
	});

	it("keeps the header tinted while the accent and background change", () => {
		setTintedBars(theme, true);
		applyAccent(theme, "#10b981");
		expect(hasTintedBars(theme)).toBe(true);
		applyBackground(theme, "#ffffff");
		expect(hasTintedBars(theme)).toBe(true);
		setTintedBars(theme, false);
		expect(hasTintedBars(theme)).toBe(false);
	});

	it("generates readable random themes", () => {
		for (let run = 0; run < 100; run++) {
			applyRandomColors(theme);
			expect(getUnreadableColors(theme)).toEqual([]);
		}
	});

	it("reports and fixes text that is hard to read", () => {
		theme.secondaryTextColor = theme.secondaryColor;
		expect(getUnreadableColors(theme)).toEqual(["secondaryTextColor"]);
		fixUnreadableColors(theme);
		expect(getUnreadableColors(theme)).toEqual([]);
		expect(
			getContrast(theme.secondaryTextColor, theme.secondaryColor),
		).toBeGreaterThanOrEqual(4.5);
	});

	it("drops a preset's editor theme once the type no longer suits it", () => {
		theme.preferredEditorTheme = "monokai";
		applyBackground(theme, "#000000");
		expect(theme.preferredEditorTheme).toBe("monokai");
		applyMode(theme, "light");
		expect(theme.preferredEditorTheme).toBeNull();
	});

	it("updates the type when the page background is changed on its own", () => {
		theme.preferredEditorTheme = "monokai";
		theme.preferredTerminalTheme = "ocean";
		setColor(theme, "primaryColor", "#ffffff");
		expect(theme.type).toBe("dark");
		expect(theme.preferredEditorTheme).toBe("monokai");
		setColor(theme, "secondaryColor", "#ffffff");
		expect(theme.type).toBe("light");
		expect(theme.preferredEditorTheme).toBeNull();
		expect(theme.preferredTerminalTheme).toBeNull();
	});

	it("checks success text against the page", () => {
		theme.successTextColor = theme.secondaryColor;
		expect(getUnreadableColors(theme)).toEqual(["successTextColor"]);
		fixUnreadableColors(theme);
		expect(getUnreadableColors(theme)).toEqual([]);
	});
});

describe("theme code", () => {
	it("keeps the editor and terminal themes a preset came with", () => {
		theme.preferredEditorTheme = "solarizedDark";
		theme.preferredTerminalTheme = "ocean";
		expect(parseThemeCode(stringifyThemeCode(theme))).toMatchObject({
			preferredEditorTheme: "solarizedDark",
			preferredTerminalTheme: "ocean",
		});
	});

	it("ignores editor and terminal themes that aren't text", () => {
		const code = '{"primaryColor":"#112233","preferredEditorTheme":{"a":1}}';
		expect(parseThemeCode(code)?.preferredEditorTheme).toBeNull();
	});

	it("round-trips a theme", () => {
		theme.popupBorderRadius = "12px";
		const parsed = parseThemeCode(stringifyThemeCode(theme));
		expect(parsed?.cssVariables).toBe(theme.cssVariables);
		expect(parsed?.type).toBe("dark");
	});

	it("accepts curly quotes", () => {
		const parsed = parseThemeCode("{“primaryColor”: “#112233”}");
		expect(parsed?.primaryColor).toBe("#112233");
	});

	it("rejects text without colors", () => {
		for (const text of ["", "nope", "[]", "{}", '{"primaryColor":"red;}"}']) {
			expect(parseThemeCode(text)).toBeNull();
		}
	});

	it("drops unsafe values and limits sizes", () => {
		const parsed = parseThemeCode(
			JSON.stringify({
				primaryColor: "#112233",
				secondaryColor: "#fff} body{display:none",
				popupBorderRadius: "999px",
				fileTabWidth: "calc(1px)",
			}),
		);
		expect(parsed?.primaryColor).toBe("#112233");
		expect(parsed?.cssVariables).not.toContain("body");
		expect(parsed?.popupBorderRadius).toBe("24px");
		expect(parsed?.fileTabWidth).toBe("120px");
	});
});

describe("ThemeDraft", () => {
	it("leaves the source alone and undoes edits", () => {
		const draft = new ThemeDraft(theme);
		draft.edit((edited) => applyAccent(edited, "#ef4444"));
		expect(theme.activeColor).toBe("#3b82f6");
		expect(draft.isDirty).toBe(true);
		draft.undo();
		expect(draft.theme.activeColor).toBe("#3b82f6");
		expect(draft.isDirty).toBe(false);
		expect(draft.canUndo).toBe(false);
	});

	it("undoes a whole slider drag at once", () => {
		const draft = new ThemeDraft(theme);
		for (const size of ["5px", "9px", "14px"]) {
			draft.edit((edited) => {
				edited.popupBorderRadius = size;
			}, "popupBorderRadius");
		}
		draft.undo();
		expect(draft.theme.popupBorderRadius).toBe("4px");
	});

	it("undoes each slider drag separately, also across a save", () => {
		const draft = new ThemeDraft(theme);
		const drag = (size: string) =>
			draft.edit((edited) => {
				edited.popupBorderRadius = size;
			}, "popupBorderRadius");
		drag("9px");
		draft.markSaved();
		drag("14px");
		draft.endGroup();
		drag("20px");
		draft.undo();
		expect(draft.theme.popupBorderRadius).toBe("14px");
		draft.undo();
		expect(draft.theme.popupBorderRadius).toBe("9px");
		expect(draft.isDirty).toBe(false);
	});

	it("restores the colors a preset replaced", () => {
		const draft = new ThemeDraft(theme);
		const preset = new ThemeBuilder("Preset");
		copyTheme(preset, theme);
		applyBackground(preset, "#ffffff");
		draft.load(preset);
		expect(draft.theme.type).toBe("light");
		expect(draft.theme.name).toBe("Custom");
		draft.undo();
		expect(draft.theme.type).toBe("dark");
	});
});

function createColor(color: string) {
	const rgb = parseColor(color);
	return {
		rgb,
		get hex() {
			return Hex.fromRgb(rgb);
		},
		get hsl() {
			return Hsl.fromRgb(rgb);
		},
		darken: () => createColor(color),
	};
}

function parseColor(color: string): Rgb {
	if (color.startsWith("#")) {
		const [r, g, b] = [1, 3, 5].map((start) =>
			Number.parseInt(color.slice(start, start + 2), 16),
		);
		return new Rgb(r, g, b);
	}
	const [r, g, b, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
	return new Rgb(r, g, b, a);
}

function parseJSON(text: string) {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}
