// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

it.each([
	["applies another color", "#ff0000", [["#ff0000"]]],
	["ignores the color it opened with", "#FFFFFF", []],
	["ignores a cancelled picker", null, []],
])("%s", async (name, picked, calls) => {
	const onSelect = vi.fn();
	const pickColor = vi.fn(async () => picked);
	const row = createRow({ onSelect, pickColor });
	row.update([]);

	row.$element.querySelector(".custom").click();
	await new Promise((resolve) => setTimeout(resolve));

	expect(pickColor).toHaveBeenCalledExactlyOnceWith("#ffffff", "Background");
	expect(onSelect.mock.calls).toEqual(calls);
});

function createRow({ onSelect, pickColor }) {
	const { default: swatchRow } = loadSourceModule(
		"src/pages/customTheme/swatchRow.js",
		{
			"theme/contrast": {
				isSameColor: (first, second) =>
					first.toLowerCase() === second.toLowerCase(),
			},
		},
		{ tag, strings: {} },
	);
	return swatchRow({
		title: "Background",
		isActive: () => false,
		getColor: () => "#ffffff",
		onSelect,
		pickColor,
	});
}
