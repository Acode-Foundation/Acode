// @vitest-environment happy-dom
import { createRequire } from "node:module";
import highlightMatches from "components/inputhints/highlightMatches";
import tag from "html-tag-js";
import rankMatches from "utils/fuzzyMatch";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

const inputhints = loadSourceModule(
	"src/components/inputhints/index.js",
	{
		"./style.scss": {},
		dompurify: { sanitize: (html) => html },
		"utils/fuzzyMatch": { __esModule: true, default: rankMatches },
		"utils/motion": { getTranslation: () => ({ x: 0, y: 0 }) },
		"./highlightMatches": { __esModule: true, default: highlightMatches },
	},
	{
		tag,
		document,
		window,
		app: document.body,
		strings: { "no result": "No result" },
	},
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

	it("does not match the markup of a hint", async () => {
		const { $input, $hints } = openHints([
			{ value: "dark", text: '<span class="title">Dark</span>' },
		]);

		type($input, "span");

		await vi.waitFor(() => {
			expect($hints.textContent).toBe("No result");
		});
	});

	it("marks the matched characters only where a hint allows it", () => {
		const { $input, $hints } = openHints([
			{
				value: "save",
				text: "<div><b data-highlight>Save a file</b><i>File</i></div>",
			},
		]);

		type($input, "sv file");
		press($input, "ArrowDown");

		expect($hints.querySelector("div").innerHTML).toBe(
			'<b data-highlight=""><mark>S</mark>a<mark>v</mark>e a <mark>file</mark></b><i>File</i>',
		);
	});

	it("lists hints that only match by value last", () => {
		const { $input, $hints } = openHints([
			{ value: "ocean", text: "Blue" },
			{ value: "dark", text: "Ocean night" },
			{ value: "ocean-2", search: "Green", text: "Green" },
		]);

		type($input, "ocean");
		press($input, "ArrowDown");

		expect([...$hints.children].map((hint) => hint.textContent)).toEqual([
			"Ocean night",
			"Blue",
		]);
	});

	it("selects the best match, not the hint that was active before typing", () => {
		const { $input, $hints, onSelect } = openHints([
			{ value: "javascript", text: "JavaScript", active: true },
			{ value: "java", text: "Java" },
		]);

		expect($hints.children[0].className).toBe("active");
		type($input, "java");
		press($input, "Enter");

		expect($hints.querySelectorAll(".active")).toHaveLength(1);
		expect(onSelect).toHaveBeenCalledExactlyOnceWith("java");
	});

	it("matches hints that are plain strings", async () => {
		const { $input, $hints } = openHints(["undo", "redo"]);

		type($input, "red");

		await vi.waitFor(() => {
			expect($hints.textContent).toBe("redo");
		});

		type($input, "def");

		await vi.waitFor(() => {
			expect($hints.textContent).toBe("No result");
		});
	});

	it("selects a match of the typed text when Enter follows at once", () => {
		const { $input, onSelect } = openHints();

		type($input, "ocean");
		press($input, "Enter");

		expect(onSelect).toHaveBeenCalledExactlyOnceWith("ocean");
	});

	it("selects nothing when Enter is pressed without a match", () => {
		const { $input, $hints, onSelect } = openHints();

		type($input, "zzzz");
		press($input, "Enter");

		expect($hints.textContent).toBe("No result");
		expect(onSelect).not.toHaveBeenCalled();
		expect($hints.isConnected).toBe(true);
	});

	it("waits for the hints of the typed text before Enter selects one", async () => {
		const provider = vi.fn((setHints, modification, query) =>
			setHints([query ? "typed.js" : "first.js"]),
		);
		const { $input, onSelect } = openHints(provider, { dynamic: true });

		type($input, "typed");
		press($input, "Enter");

		expect(onSelect).not.toHaveBeenCalled();
		await vi.waitFor(() => {
			expect(onSelect).toHaveBeenCalledExactlyOnceWith("typed.js");
		});
	});

	it("stays closed when hints arrive after the input lost focus", () => {
		let setHints;
		const { $input, $hints } = openHints((callback) => {
			setHints = callback;
		});

		$input.blur();
		setHints(["undo"]);

		expect($hints.isConnected).toBe(false);
	});

	it("shows hints that replace the list while typing as they are", () => {
		let setHints;
		const { $input, $hints } = openHints((callback) => {
			setHints = callback;
			callback(["origin"]);
		});

		type($input, "acode");
		setHints([{ value: "0", text: "No repositories found" }]);
		press($input, "ArrowDown");

		expect($hints.textContent).toBe("No repositories found");
	});

	it("filters the first hints when they arrive after typing", () => {
		let setHints;
		const { $input, $hints } = openHints((callback) => {
			setHints = callback;
		});

		type($input, "red");
		setHints(["undo", "redo"]);

		expect($hints.textContent).toBe("redo");
	});

	it("opens again for new hints when the input is still focused", () => {
		let setHints;
		const { $input, $hints, onSelect } = openHints((callback) => {
			setHints = callback;
			callback(["taken-name"]);
		});

		tap($hints.children[0]);
		expect($hints.isConnected).toBe(false);
		setHints(["other-name"]);

		expect($hints.isConnected).toBe(true);
		press($input, "Enter");
		expect(onSelect).toHaveBeenLastCalledWith("other-name");
	});

	it("searches changed hints again when the same text is sent", async () => {
		const hints = [{ value: "a", text: "Alpha" }];
		const { $input, $hints } = openHints(hints);

		type($input, "o");
		press($input, "ArrowDown");
		expect($hints.textContent).toBe("No result");
		hints[0].text = "Omega";
		hints.push({ value: "b", text: "Bravo" });
		type($input, "o");

		await vi.waitFor(() => {
			expect($hints.textContent).toBe("OmegaBravo");
		});
	});

	it("moves the active hint with the arrow keys", () => {
		const { $input, $hints, onSelect } = openHints();

		press($input, "ArrowDown");

		const $active = $hints.children[1];
		expect($active.getAttribute("aria-selected")).toBe("true");
		expect($hints.children[0].getAttribute("aria-selected")).toBe("false");
		expect($input.getAttribute("aria-activedescendant")).toBe($active.id);
		press($input, "Enter");
		expect(onSelect).toHaveBeenCalledExactlyOnceWith("ocean");
	});
});

function openHints(
	hints = [
		{ value: "dark", text: "Dark" },
		{ value: "ocean", text: "Ocean" },
	],
	options = {},
) {
	const $input = document.createElement("input");
	const onSelect = vi.fn();
	document.body.append($input);
	const { container: $hints } = inputhints($input, hints, onSelect, options);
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

function type($input, text) {
	$input.value = text;
	fire($input, "input");
}

function press($input, key) {
	for (const type of ["keydown", "keypress"]) {
		$input.dispatchEvent(
			new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
		);
	}
}

function fire($element, type) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	$element.dispatchEvent(event);
	return event;
}
