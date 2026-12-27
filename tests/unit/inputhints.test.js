// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const inputhints = loadSourceModule(
	"src/components/inputhints/index.js",
	{
		"./style.scss": {},
		dompurify: { sanitize: (html) => html },
	},
	{ tag, document, window, app: document.body, strings: {} },
).default;

describe("inputhints", () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it("selects the tapped hint without focusing the input again", () => {
		const { $input, $hints, onSelect } = openHints();
		const focus = vi.spyOn($input, "focus");

		tap($hints.children[1]);

		expect(focus).not.toHaveBeenCalled();
		expect(onSelect).toHaveBeenCalledExactlyOnceWith("ocean");
		expect($hints.isConnected).toBe(false);
	});

	it("keeps the input focused while a hint is pressed", () => {
		const { $hints } = openHints();

		const mousedown = fire($hints.children[1], "mousedown");

		expect(mousedown.defaultPrevented).toBe(true);
	});

	it("dismisses the input when the tapped hint has no value", () => {
		const { $input, $hints, onSelect } = openHints([
			{ value: "", text: "No matches found" },
		]);
		const onBlur = vi.fn();
		$input.addEventListener("blur", onBlur);

		tap($hints.children[0]);

		expect(onBlur).toHaveBeenCalledOnce();
		expect(onSelect).not.toHaveBeenCalled();
		expect($hints.isConnected).toBe(false);
	});

	it("leaves touches alone so the list can scroll", () => {
		const { $hints, onSelect } = openHints();

		const touchstart = fire($hints.children[1], "touchstart");
		fire($hints.children[1], "touchmove");
		fire($hints.children[1], "touchcancel");

		expect(touchstart.defaultPrevented).toBe(false);
		expect(onSelect).not.toHaveBeenCalled();
		expect($hints.isConnected).toBe(true);
	});

	it("closes on blur after the list was scrolled", () => {
		const { $input, $hints } = openHints();

		fire($hints.children[1], "touchstart");
		fire($hints.children[1], "touchcancel");
		$input.blur();

		expect($hints.isConnected).toBe(false);
	});

	it("filters the hints while typing", async () => {
		const { $input, $hints } = openHints();

		$input.value = "ocean";
		fire($input, "input");

		await vi.waitFor(() => {
			expect([...$hints.children].map((hint) => hint.textContent)).toEqual([
				"Ocean",
			]);
		});
	});

	it("matches the search text of a hint instead of its markup", async () => {
		const { $input, $hints } = openHints([
			{ value: "ocean", search: "Ocean", text: "Ocean <small>Dark</small>" },
			{ value: "dark", search: "Dark", text: "Dark <small>Dark</small>" },
		]);

		$input.value = "dark";
		fire($input, "input");

		await vi.waitFor(() => {
			expect($hints.children).toHaveLength(1);
		});
		expect($hints.children[0].getAttribute("value")).toBe("dark");
	});
});

function openHints(
	hints = [
		{ value: "dark", text: "Dark" },
		{ value: "ocean", text: "Ocean" },
	],
) {
	const $input = document.createElement("input");
	const onSelect = vi.fn();
	document.body.append($input);
	const { container: $hints } = inputhints($input, hints, onSelect);
	$input.focus();
	return { $input, $hints, onSelect };
}

function tap($element) {
	for (const type of [
		"touchstart",
		"touchend",
		"mousedown",
		"mouseup",
		"click",
	]) {
		fire($element, type);
	}
}

function fire($element, type) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	$element.dispatchEvent(event);
	return event;
}
