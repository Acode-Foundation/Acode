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
	const loader = openLoader({ "lib/actionStack": actionStack });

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

it("dims the system bars only while the loading dialog is on screen", () => {
	vi.useFakeTimers();
	let dimCount = 0;
	const loader = openLoader({
		"lib/restoreTheme": (darken) => (dimCount += darken ? 1 : -1),
	});

	const dialog = loader.create("Restoring");
	expect(dimCount).toBe(1);
	dialog.hide();
	expect(dimCount).toBe(0);
	dialog.hide();
	expect(dimCount).toBe(0);
	dialog.show();
	expect(dimCount).toBe(1);
	dialog.hide();
	dialog.destroy();
	expect(dimCount).toBe(0);
	vi.runAllTimers();

	loader.create("Validating").hide();
	const next = loader.create("Restoring");
	expect(dimCount).toBe(1);
	loader.create("Replacing");
	expect(dimCount).toBe(1);
	next.destroy();
	vi.runAllTimers();
	expect(dimCount).toBe(0);
});

function openLoader(modules) {
	return loadSourceModule(
		"src/dialogs/loader.js",
		{
			"components/tailSpin.js": () => "",
			dompurify: { sanitize: (text) => text },
			"html-tag-js/ref": () => ({}),
			"lib/actionStack": { freeze: vi.fn(), unfreeze: vi.fn() },
			"lib/restoreTheme": vi.fn(),
			...modules,
		},
		{ app: document.body, document, setTimeout, tag },
	).default;
}
