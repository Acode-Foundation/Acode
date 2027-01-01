// @vitest-environment happy-dom

import PatternHistory from "sidebarApps/searchInFiles/patternHistory";
import patternSuggestions from "sidebarApps/searchInFiles/patternSuggestions";
import confirm from "dialogs/confirm";
import keyboardHandler from "handlers/keyboard";
import actionStack from "lib/actionStack";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sidebarApps/searchInFiles/patternSuggestions.scss", () => ({}));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("handlers/keyboard", () => ({
	default: { on: vi.fn(), off: vi.fn() },
}));
vi.mock("lib/actionStack", () => ({
	default: { push: vi.fn(), remove: vi.fn() },
}));

const REGEX = {
	value: "(const|let) \\w+",
	caseSensitive: true,
	wholeWord: false,
	regExp: true,
};

let history;
let $input;
let onSelect;
let suggestions;

beforeEach(() => {
	localStorage.clear();
	vi.clearAllMocks();
	vi.stubGlobal("strings", {
		clear: "clear",
		remove: "Remove",
		"recently used": "Recently used",
		"restore warning": "Continue?",
	});
	document.body.innerHTML = "<div><div><textarea></textarea></div></div>";
	$input = document.querySelector("textarea");
	history = new PatternHistory("test-patterns");
	onSelect = vi.fn();
	suggestions = patternSuggestions($input, {
		history,
		getCurrent: () => ({ value: $input.value }),
		onSelect,
	});
});

afterEach(() => {
	suggestions.hide();
	vi.unstubAllGlobals();
});

describe("pattern history", () => {
	it("persists patterns with their options, newest first and without duplicates", () => {
		history.add({ value: "alpha" });
		history.add(REGEX);
		history.add({ value: "beta" });
		history.add(REGEX);

		expect(new PatternHistory("test-patterns").recent({ value: "" })).toEqual([
			REGEX,
			{ value: "beta" },
			{ value: "alpha" },
		]);
	});

	it("keeps a regex when the same text is searched without it", () => {
		const plain = { ...REGEX, regExp: false };
		history.add(REGEX);
		history.add(plain);

		expect(history.recent({ value: "" })).toEqual([plain, REGEX]);
		expect(history.match(plain)).toEqual([REGEX]);

		history.remove(plain);
		expect(history.recent({ value: "" })).toEqual([REGEX]);
	});

	it("keeps exact whitespace and skips blank patterns", () => {
		history.add({ value: "  foo\nbar " });
		history.add({ value: "  " });

		expect(history.recent({ value: "" })).toEqual([{ value: "  foo\nbar " }]);
	});

	it("keeps the 30 newest patterns", () => {
		for (let i = 0; i < 40; i++) history.add({ value: `pattern ${i}` });

		expect(history.recent({ value: "" })).toHaveLength(30);
		expect(history.recent({ value: "" })[0].value).toBe("pattern 39");
	});

	it("matches prefixes first and leaves out the text already typed", () => {
		for (const value of ["alpha", "Alphabet", "my alpha", "beta"]) {
			history.add({ value });
		}

		expect(history.match({ value: "alpha" }).map(({ value }) => value)).toEqual(
			["Alphabet", "my alpha"],
		);
	});

	it("saves a held pattern once other text replaces it", () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		history.hold(REGEX);
		now.mockReturnValue(2000);
		history.release(`${REGEX.value} =`);
		expect(history.recent({ value: "" })).toEqual([]);

		history.release("");
		expect(history.recent({ value: "" })).toEqual([REGEX]);
		now.mockRestore();
	});

	it("doesn't bring back a held pattern after clearing", () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(0);
		history.hold(REGEX);
		now.mockReturnValue(2000);
		history.clear();
		history.release("");

		expect(history.recent({ value: "" })).toEqual([]);
		now.mockRestore();
	});

	it("starts empty when the stored value is damaged", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		localStorage.setItem("test-patterns", "{oops");

		expect(new PatternHistory("test-patterns").recent({ value: "" })).toEqual(
			[],
		);
	});
});

describe("pattern suggestions", () => {
	it("shows nothing without history or matches", () => {
		$input.focus();
		expect(panel()).toBeNull();

		history.add({ value: "alpha" });
		type("zzz");
		expect(panel()).toBeNull();
	});

	it("shows recent patterns on focus and filters them while typing", () => {
		for (const value of ["one", "two", "three", "four", "tone", "stone"]) {
			history.add({ value });
		}
		$input.focus();
		expect(shownPatterns()).toHaveLength(6);

		type("one");
		expect(shownPatterns()).toEqual(["stone", "tone"]);
		expect(panel().querySelector("mark").textContent).toBe("one");

		type("t");
		expect(shownPatterns()).toHaveLength(3);
	});

	it("stays compact while the input has text, so results stay visible", () => {
		for (const value of ["one", "two", "three", "four"]) {
			history.add({ value });
		}
		$input.value = "five";
		$input.focus();

		expect(shownPatterns()).toHaveLength(3);
		expect(panel().classList.contains("compact")).toBe(true);
	});

	it("keeps the results in place until a tap on them has finished", async () => {
		history.add({ value: "alpha" });
		$input.focus();
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		$input.blur();
		expect(panel()).not.toBeNull();

		const wasOpenOnClick = vi.fn(() => Boolean(panel()));
		document.body.addEventListener("click", wasOpenOnClick, { once: true });
		document.body.click();

		expect(wasOpenOnClick).toHaveReturnedWith(true);
		await vi.waitFor(() => expect(panel()).toBeNull());
	});

	it("selects a tapped pattern with its options and closes", () => {
		history.add(REGEX);
		$input.focus();
		expect(
			[...panel().querySelectorAll(".option")].map((el) => el.textContent),
		).toEqual(["aA", ".*"]);

		panel().querySelector(".pattern").click();

		expect(onSelect).toHaveBeenCalledExactlyOnceWith(REGEX);
		expect(panel()).toBeNull();
		expect(document.activeElement).not.toBe($input);
	});

	it("shows patterns as text, not HTML", () => {
		history.add({ value: "<b>x</b>" });
		$input.focus();

		expect(shownPatterns()).toEqual(["<b>x</b>"]);
		expect(panel().querySelector("b")).toBeNull();
	});

	it("removes one pattern without selecting it", () => {
		history.add({ value: "alpha" });
		history.add({ value: "beta" });
		$input.focus();
		panel().querySelector(".remove-pattern").click();

		expect(shownPatterns()).toEqual(["alpha"]);
		expect(history.recent({ value: "" })).toEqual([{ value: "alpha" }]);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it.each([
		[true, 0],
		[false, 1],
	])("clears the history only when confirmed (%s)", async (confirmed, left) => {
		confirm.mockResolvedValue(confirmed);
		history.add({ value: "alpha" });
		$input.focus();
		panel().querySelector(".suggestions-header button").click();
		await Promise.resolve();
		await Promise.resolve();

		expect(history.recent({ value: "" })).toHaveLength(left);
	});

	it("moves through patterns with the arrow keys, newest first", () => {
		history.add({ value: "alpha" });
		history.add({ value: "beta" });
		$input.focus();

		press("ArrowDown");
		expect(activePattern()).toBe("beta");
		press("ArrowDown");
		press("ArrowDown");
		expect(activePattern()).toBe("alpha");
		press("ArrowUp");
		press("Enter");

		expect(onSelect).toHaveBeenCalledExactlyOnceWith({ value: "beta" });
	});

	it("leaves Enter and multiline arrow keys to the input", () => {
		history.add({ value: "alpha" });
		$input.focus();
		expect(press("Enter").defaultPrevented).toBe(false);

		$input.value = "one\ntwo";
		expect(press("ArrowDown").defaultPrevented).toBe(false);
		expect(press("ArrowUp").defaultPrevented).toBe(false);
	});

	it("cleans up when a tap swaps the panel's sidebar app out", async () => {
		history.add({ value: "alpha" });
		$input.focus();
		const $container = document.body.firstElementChild;
		const $icon = document.createElement("span");
		$icon.onclick = () => $container.remove();
		document.body.append($icon);
		$icon.click();
		await vi.waitFor(() =>
			expect(actionStack.remove).toHaveBeenCalledExactlyOnceWith(
				"pattern-suggestions",
			),
		);

		document.body.append($container);
		expect(panel()).toBeNull();
		$input.click();
		expect(panel()).not.toBeNull();
		expect(actionStack.push).toHaveBeenCalledTimes(2);
	});

	it("closes as soon as the keyboard starts hiding", () => {
		history.add({ value: "alpha" });
		$input.focus();
		const [eventName, onKeyboardHide] = keyboardHandler.on.mock.calls[0];
		expect(eventName).toBe("keyboardHideStart");

		onKeyboardHide();
		expect(panel()).toBeNull();
		expect(document.activeElement).toBe($input);
		expect(keyboardHandler.off).toHaveBeenCalledExactlyOnceWith(
			"keyboardHideStart",
			onKeyboardHide,
		);
	});

	it("closes with back, Escape and a tap outside", async () => {
		history.add({ value: "alpha" });
		$input.focus();
		actionStack.push.mock.calls[0][0].action();
		expect(panel()).toBeNull();

		press("ArrowDown");
		expect(panel()).not.toBeNull();
		press("Escape");
		expect(panel()).toBeNull();

		press("ArrowDown");
		document.body.click();
		await vi.waitFor(() => expect(panel()).toBeNull());
		expect(actionStack.remove).toHaveBeenCalledTimes(3);
	});
});

function panel() {
	return document.querySelector(".pattern-suggestions");
}

function shownPatterns() {
	return [...panel().querySelectorAll(".pattern")].map((el) => el.textContent);
}

function activePattern() {
	return panel().querySelector("li.active .pattern").textContent;
}

function type(value) {
	$input.value = value;
	$input.dispatchEvent(new Event("input", { bubbles: true }));
}

function press(key) {
	const event = new KeyboardEvent("keydown", {
		key,
		bubbles: true,
		cancelable: true,
	});
	$input.dispatchEvent(event);
	return event;
}
