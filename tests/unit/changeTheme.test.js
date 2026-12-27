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

function setup() {
	const palette = vi.fn();
	const apply = vi.fn();
	const updateSystemThemeWatcher = vi.fn();
	const openCustomTheme = vi.fn();
	const { default: changeTheme } = loadSourceModule(
		"src/palettes/changeTheme/index.js",
		{
			"./style.scss": {},
			"components/palette": asDefault(palette),
			"lib/config": asDefault({}),
			"lib/settings": asDefault({}),
			"pages/customTheme": asDefault(openCustomTheme),
			"theme/list": { ...asDefault({ apply }), updateSystemThemeWatcher },
			"../changeEditorTheme": asDefault(vi.fn()),
		},
		{ strings: {} },
	);
	changeTheme("app");
	const onselect = palette.mock.calls[0][1];

	return {
		apply,
		updateSystemThemeWatcher,
		openCustomTheme,
		pick: (theme) => onselect(JSON.stringify({ type: "app", theme })),
	};
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
