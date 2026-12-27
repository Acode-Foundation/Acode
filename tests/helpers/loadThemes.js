import { createRequire } from "node:module";
import tag from "html-tag-js";
import Hex from "utils/color/hex";
import Hsl from "utils/color/hsl";
import Rgb from "utils/color/rgb";
import { vi } from "vitest";
import { loadSourceModule } from "./loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

/** Loads the real theme modules around the given saved settings. */
export default function loadThemes({
	appTheme = "dark",
	hasPro = false,
	supported = true,
	device = { isDark: true },
	editorManager = null,
} = {}) {
	const settings = {
		value: { appTheme },
		on: vi.fn(),
		update: vi.fn((changes) => Object.assign(settings.value, changes)),
	};
	const setUiTheme = vi.fn();
	const updateActiveTerminals = vi.fn();
	const glass = {
		__esModule: true,
		default: vi.fn(() => ""),
		onTransparencyChange: vi.fn(),
	};
	const globals = {
		tag,
		document,
		localStorage: {},
		clearTimeout,
		setTimeout: vi.fn(),
		window: { matchMedia: () => new EventTarget() },
		system: { setUiTheme },
		editorManager,
		DOES_SUPPORT_THEME: supported,
	};
	const color = loadColor();
	const builder = loadSourceModule("src/theme/builder.js", {
		"utils/color": color,
	});
	const preInstalled = loadSourceModule("src/theme/preInstalled.js", {
		"lib/settings": settings,
		"./builder": builder,
		"./list": { apply: (...options) => list.apply(...options) },
	});
	const list = loadSourceModule(
		"src/theme/list.js",
		{
			"components/terminal/terminalDefaults": loadSourceModule(
				"src/components/terminal/terminalDefaults.js",
				{ "lib/settings": settings },
			),
			"lib/fonts": { setFont: vi.fn() },
			"lib/settings": settings,
			"lib/systemConfiguration": { isDeviceDarkTheme: () => device.isDark },
			"settings/terminalSettings": { updateActiveTerminals },
			"utils/color": color,
			"./builder": builder,
			"./glass": glass,
			"./preInstalled": preInstalled,
		},
		globals,
	).default;
	defineCapitalize(list.init);
	const restoreTheme = loadSourceModule(
		"src/lib/restoreTheme.js",
		{
			"theme/list": list,
			"utils/color": color,
			"./settings": settings,
		},
		globals,
	).default;
	const lockPaidTheme = loadSourceModule("src/lib/lockPaidTheme.js", {
		"theme/list": list,
		"./config": { HAS_PRO: hasPro },
		"./settings": settings,
	}).default;
	return {
		ThemeBuilder: builder.default,
		builtInThemes: preInstalled.default,
		glass,
		list,
		localStorage: globals.localStorage,
		lockPaidTheme,
		restoreTheme,
		settings,
		setUiTheme,
		updateActiveTerminals,
		updateSystemTheme: preInstalled.updateSystemTheme,
	};
}

export function readChannels(color) {
	if (color.startsWith("#")) {
		return color
			.match(/[\da-f]{2}/gi)
			.map((channel) => Number.parseInt(channel, 16));
	}
	return color.match(/\d+/g).slice(0, 3).map(Number);
}

/** The module runs in its own VM realm, without the app's String helpers. */
function defineCapitalize(moduleFunction) {
	const { prototype } = moduleFunction.constructor("return String")();
	prototype.capitalize = function () {
		return String(this);
	};
}

/** The real color module, with a canvas that paints one opaque pixel. */
function loadColor() {
	let fill = "#000000";
	const context = {
		// Canvases keep their fill when given something that isn't a color.
		set fillStyle(value) {
			if (/^(#|rgb)/.test(value)) fill = value;
		},
		canvas: { width: 1, height: 1 },
		clearRect: vi.fn(),
		fillRect: vi.fn(),
		getImageData: () => ({ data: [...readChannels(fill), 255] }),
	};
	return loadSourceModule(
		"src/utils/color/index.js",
		{ "./hex": Hex, "./hsl": Hsl, "./rgb": Rgb },
		{ tag: () => ({ getContext: () => context }) },
	).default;
}
