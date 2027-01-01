// @vitest-environment happy-dom
import TerminalThemeManager from "components/terminal/terminalThemeManager";
import { describe, expect, it, vi } from "vitest";
import loadThemes from "../helpers/loadThemes";

describe("preferred terminal theme", () => {
	it("exists for every built-in theme with a preferred editor theme", () => {
		const { builtInThemes } = open();
		const terminalThemes = TerminalThemeManager.getThemeNames();

		for (const theme of builtInThemes) {
			if (!theme.preferredEditorTheme) continue;
			expect(terminalThemes, theme.name).toContain(
				theme.preferredTerminalTheme,
			);
		}
	});

	it("is applied with the editor theme each time an app theme is chosen", () => {
		const editor = { setTheme: vi.fn() };
		const { list, settings, updateActiveTerminals } = open({
			editorManager: { editor },
		});
		settings.value.terminalSettings = { fontSize: 20, theme: "dark" };

		for (const [id, editorTheme, terminalTheme] of [
			["ocean", "solarizedDark", "ocean"],
			["bling", "tokyoNight", "tokyoNight"],
			["glass", "noctisLilac", "glass"],
		]) {
			list.apply(id, true);
			expect(editor.setTheme).toHaveBeenLastCalledWith(editorTheme);
			expect(updateActiveTerminals).toHaveBeenLastCalledWith(
				"theme",
				terminalTheme,
			);
			expect(settings.value.terminalSettings).toMatchObject({
				fontSize: 20,
				theme: terminalTheme,
			});
		}
	});

	it("is saved before the first terminal is opened", () => {
		const { list, settings } = open();
		expect(settings.value).not.toHaveProperty("terminalSettings");

		list.apply("ocean", true);

		expect(settings.value.terminalSettings).toMatchObject({
			fontSize: 12,
			theme: "ocean",
		});
	});

	it("keeps the user's own terminal theme when the app starts", () => {
		const { list, settings } = loadThemes({ appTheme: "ocean", hasPro: true });
		settings.value.terminalSettings = { theme: "dracula" };

		list.init();

		expect(settings.value.terminalSettings.theme).toBe("dracula");
	});

	it("follows the device while System is used", () => {
		const device = { isDark: true };
		const { settings, updateSystemTheme } = open({
			appTheme: "system",
			device,
		});
		expect(settings.value).toMatchObject({
			editorTheme: "one_dark",
			terminalSettings: { theme: "dark" },
		});

		device.isDark = false;
		updateSystemTheme(device.isDark);

		expect(settings.value).toMatchObject({
			editorTheme: "noctisLilac",
			terminalSettings: { theme: "light" },
		});
	});
});

function open(options) {
	const app = loadThemes({ hasPro: true, ...options });
	app.list.init();
	return app;
}
