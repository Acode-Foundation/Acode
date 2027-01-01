import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

it("follows the device again when System is picked after an unsaved theme", () => {
	const { pick, updateSystemThemeWatcher, apply } = setup();

	pick("system");

	expect(updateSystemThemeWatcher).toHaveBeenCalledExactlyOnceWith("system");
	expect(apply).toHaveBeenCalledExactlyOnceWith("system", true);
});

it("leaves the System theme alone until a custom theme is saved", () => {
	const { pick, updateSystemThemeWatcher, apply, openCustomTheme } = setup();

	pick("custom");

	expect(openCustomTheme).toHaveBeenCalledOnce();
	expect(updateSystemThemeWatcher).not.toHaveBeenCalled();
	expect(apply).not.toHaveBeenCalled();
});

it("shows whether each theme is light or dark", () => {
	const { rows } = setup([
		{ id: "glass", name: "Glass", type: "light" },
		{ id: "dark", name: "Dark", type: "dark" },
	]);

	expect(rows()).toEqual([
		'<div class="theme-item"><span data-highlight>Glass</span><span class="icon check"></span><small>Hell</small></div>',
		'<div class="theme-item"><span data-highlight>Dark</span><small>Dunkel</small></div>',
	]);
});

it("finds themes by name, not by their light or dark label", () => {
	const { hints } = setup([{ id: "ocean", name: "Ocean", type: "dark" }]);

	expect(hints()[0].search).toBe("Ocean");
});

function setup(themes = []) {
	const strings = { light: "Hell", dark: "Dunkel" };
	const palette = vi.fn();
	const apply = vi.fn();
	const updateSystemThemeWatcher = vi.fn();
	const openCustomTheme = vi.fn();
	const { default: changeTheme } = loadSourceModule(
		"src/palettes/changeTheme/index.js",
		{
			"components/palette": asDefault(palette),
			"lib/config": asDefault({}),
			"lib/settings": asDefault({ value: { appTheme: "glass" } }),
			"pages/customTheme": asDefault(openCustomTheme),
			"theme/list": {
				...asDefault({ apply, list: () => themes }),
				updateSystemThemeWatcher,
			},
			"../changeEditorTheme": asDefault(vi.fn()),
			"../themeItem": loadSourceModule(
				"src/palettes/themeItem/index.js",
				{ "./style.scss": {} },
				{ strings },
			),
		},
		{ strings },
	);
	changeTheme("app");
	const [generateHints, onselect] = palette.mock.calls[0];

	return {
		apply,
		updateSystemThemeWatcher,
		openCustomTheme,
		hints: generateHints,
		rows: () => generateHints().map(({ text }) => text),
		pick: (theme) => onselect(JSON.stringify({ type: "app", theme })),
	};
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
