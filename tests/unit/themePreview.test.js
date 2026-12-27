// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import colorGroups from "pages/customTheme/colorGroups";
import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const strings = new Proxy({}, { get: (target, key) => String(key) });

it("lets every color be picked from the preview", () => {
	const onPick = vi.fn();
	const { $element } = createPreview(onPick);
	const colors = colorGroups.flatMap((group) => group.colors);

	for (const color of colors) {
		$element.querySelector(`[data-color="${color}"]`)?.click();
	}

	expect(onPick.mock.calls.flat()).toEqual(colors);
});

it("shows the scene that uses a changed color", () => {
	const { $element, highlight } = createPreview(vi.fn());

	highlight("popupActiveColor");
	expect(getOpenScene($element)).toBe("theme-editor:scene-dialogs");

	highlight("activeColor");
	expect(getOpenScene($element)).toBe("theme-editor:scene-dialogs");

	highlight("scrollbarColor");
	expect(getOpenScene($element)).toBe("settings");

	highlight("popupBackgroundColor");
	expect(getOpenScene($element)).toBe("theme-editor:scene-dialogs");

	highlight("popupIconColor");
	expect(getOpenScene($element)).toBe("theme-editor:scene-editor");
});

function createPreview(onPick) {
	const globals = { tag, strings, document };
	const previewPopups = loadSourceModule(
		"src/pages/customTheme/previewPopups.js",
		{ "html-tag-js": tag },
		globals,
	);
	const previewScenes = loadSourceModule(
		"src/pages/customTheme/previewScenes.js",
		{
			"html-tag-js": tag,
			"utils/helpers": asDefault({ getIconForFile: () => "file" }),
			"./previewPopups": previewPopups,
		},
		globals,
	);
	return loadSourceModule(
		"src/pages/customTheme/themePreview.js",
		{
			"html-tag-js": tag,
			"cm/themes": { getThemeConfig: () => ({}) },
			"./previewScenes": previewScenes,
		},
		globals,
	).default(onPick);
}

function getOpenScene($element) {
	return $element.querySelector('[aria-pressed="true"]').textContent.trim();
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
