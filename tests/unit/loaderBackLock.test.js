// @vitest-environment happy-dom
import tag from "html-tag-js";
import { afterEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

afterEach(() => vi.useRealTimers());

it("blocks going back only while the loading dialog is on screen", () => {
	vi.useFakeTimers();
	let isFrozen = false;
	const actionStack = {
		freeze: () => (isFrozen = true),
		unfreeze: () => (isFrozen = false),
	};
	const { default: loader } = loadSourceModule(
		"src/dialogs/loader.js",
		{
			"components/tailSpin.js": () => "",
			dompurify: { sanitize: (text) => text },
			"html-tag-js/ref": () => ({}),
			"lib/actionStack": actionStack,
			"lib/restoreTheme": vi.fn(),
		},
		{ app: document.body, document, setTimeout, tag },
	);

	loader.show();
	expect(isFrozen).toBe(false);
	const dialog = loader.create("Restoring");
	expect(isFrozen).toBe(true);
	dialog.hide();
	expect(isFrozen).toBe(false);
	dialog.show();
	expect(isFrozen).toBe(true);
	dialog.destroy();
	vi.runAllTimers();
	expect(isFrozen).toBe(false);
});
