// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import loadThemes from "../helpers/loadThemes";

const DARK_HEADER = "#23272A";
const MISSING_THEMES = ["default", "legacy", "uninstalled-plugin-theme"];

describe("app theme fallback", () => {
	it("survives dialogs before a user without Pro is moved to System", () => {
		const { list, lockPaidTheme, restoreTheme, settings, setUiTheme } =
			open("ocean");

		restoreTheme(true);
		restoreTheme();
		// Pro may still be granted by the login check, so nothing is saved yet.
		expect(settings.value.appTheme).toBe("ocean");

		lockPaidTheme();
		restoreTheme(true);
		restoreTheme();
		expect(settings.value.appTheme).toBe("system");
		expect(setUiTheme.mock.lastCall[0]).toBe(DARK_HEADER);
		expect(document.head.querySelector("#app-theme").textContent).toBe(
			list.get("system").css,
		);
	});

	it("keeps a Pro user's paid theme", () => {
		const { lockPaidTheme, restoreTheme, settings, setUiTheme } = open(
			"ocean",
			{ hasPro: true },
		);

		lockPaidTheme();
		restoreTheme(true);
		restoreTheme();

		expect(settings.value.appTheme).toBe("ocean");
		expect(setUiTheme.mock.lastCall[0]).toBe("#20202C");
	});

	it.each(MISSING_THEMES)("uses Dark when %s is saved", (id) => {
		const { list, restoreTheme, settings, setUiTheme } = open(id);

		restoreTheme(true);
		restoreTheme();
		expect(setUiTheme.mock.lastCall[0]).toBe(DARK_HEADER);
		// A plugin may still add the saved theme later in startup.
		expect(settings.value.appTheme).toBe(id);

		list.refresh();
		expect(setUiTheme.mock.lastCall[0]).toBe(DARK_HEADER);
		list.apply(id);
		expect(settings.value.appTheme).toBe("dark");
	});

	it("lists System with the device's colors while another theme is used", () => {
		const device = { isDark: true };
		const { list } = open("ocean", { hasPro: true, device });
		const getSystemType = () =>
			list.list().find(({ id }) => id === "system").type;

		expect(getSystemType()).toBe("dark");
		device.isDark = false;
		expect(getSystemType()).toBe("light");
		expect(list.get("system").primaryColor).toBe(
			list.get("light").primaryColor,
		);
	});

	it("saves no splash color for System, which may change by the next start", () => {
		const { list, localStorage } = open("ocean", { hasPro: true });
		expect(localStorage.__primary_color).toBe(list.get("ocean").primaryColor);

		list.apply("system");
		expect(localStorage.__primary_color).toBe("");
	});

	it("replaces the splash color behind the page when the theme changes", () => {
		const { style } = document.documentElement;
		style.backgroundColor = "#ffffff";
		const { list } = open("system", { device: { isDark: false } });

		list.apply("dark");
		expect(style.backgroundColor).toBe(list.get("dark").primaryColor);

		list.apply("light");
		expect(style.backgroundColor).toBe(list.get("light").primaryColor);
	});

	it("uses Dark on devices that can't show themes", () => {
		const { list, restoreTheme, settings, setUiTheme } = open("ocean", {
			hasPro: true,
			supported: false,
		});

		restoreTheme(true);
		restoreTheme();
		list.apply("ocean");

		expect(settings.value.appTheme).toBe("dark");
		expect(setUiTheme.mock.lastCall[0]).toBe(DARK_HEADER);
	});
});

function open(appTheme, options) {
	const app = loadThemes({ appTheme, ...options });
	app.list.init();
	return app;
}
