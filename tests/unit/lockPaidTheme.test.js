import ThemeBuilder from "theme/builder";
import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

vi.mock("utils/color", () => ({
	default: () => ({ blend: () => ({ hex: "#000000" }) }),
}));

it("keeps Custom paid when its saved colors load before the built-in themes", () => {
	const themes = loadThemes([new ThemeBuilder("Custom", "dark", "paid")]);
	const saved = new ThemeBuilder("Custom", "light", "free");
	saved.primaryColor = "rgb(1, 2, 3)";

	themes.update(saved);
	themes.init();

	const custom = themes.get("custom");
	expect(custom.version).toBe("paid");
	expect(custom.type).toBe("light");
	expect(custom.primaryColor).toBe("rgb(1, 2, 3)");
});

it.each([
	["moves free users off a paid theme", false, "paid", [["system", true]]],
	["leaves Pro users on a paid theme", true, "paid", []],
	["leaves free users on a free theme", false, "free", []],
])("%s", (name, hasPro, version, calls) => {
	const apply = vi.fn();
	const { default: lockPaidTheme } = loadSourceModule(
		"src/lib/lockPaidTheme.js",
		{
			"theme/list": asDefault({ get: () => ({ version }), apply }),
			"./config": asDefault({ HAS_PRO: hasPro }),
			"./settings": asDefault({ value: { appTheme: "custom" } }),
		},
	);

	lockPaidTheme();

	expect(apply.mock.calls).toEqual(calls);
});

function loadThemes(builtIn) {
	const settings = { value: { appTheme: "dark" }, on: vi.fn() };
	return loadSourceModule(
		"src/theme/list.js",
		{
			"components/terminal/terminalDefaults": {},
			"lib/fonts": asDefault({}),
			"lib/settings": asDefault(settings),
			"lib/systemConfiguration": { isDeviceDarkTheme: () => true },
			"settings/terminalSettings": { updateActiveTerminals: vi.fn() },
			"utils/color": asDefault(vi.fn()),
			"./builder": asDefault(ThemeBuilder),
			"./glass": {
				...asDefault(() => ""),
				onTransparencyChange: vi.fn(),
			},
			"./preInstalled": { ...asDefault(builtIn), updateSystemTheme: vi.fn() },
		},
		{ window: { matchMedia: () => ({ matches: true }) } },
	).default;
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
