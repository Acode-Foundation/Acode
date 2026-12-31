// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");
const platform = vi.hoisted(() => ({ isIOS: false }));
vi.mock("lib/platform", () => ({ default: platform }));

const commands = vi.hoisted(() => ({ list: [] }));
vi.mock("cm/commandRegistry", () => ({
	getCommandKeyBindings: () => commands.list,
}));

import getBindings, {
	assignShortcut,
	createSearch,
	getUsers,
	withoutShortcut,
} from "pages/keyBindings/bindingList";
import * as keyPress from "pages/keyBindings/keyPress";
import * as shortcuts from "pages/keyBindings/shortcuts";

const {
	formatShortcut,
	hasSameShortcuts,
	parseShortcut,
	shortcutsCollide,
	stringifyShortcut,
} = shortcuts;
const { readStroke, readTypedKey } = keyPress;

describe("shortcuts", () => {
	it.each([
		["Ctrl-Shift-P", "Ctrl-Shift-P", "Ctrl+Shift+P"],
		["Ctrl--", "Ctrl--", "Ctrl+-"],
		["Ctrl-+", "Ctrl-+", "Ctrl++"],
		["Ctrl-\\", "Ctrl-\\", "Ctrl+\\"],
		["Alt-Shift-Down", "Alt-Shift-ArrowDown", "Alt+Shift+↓"],
		["Escape", "Escape", "Esc"],
		["Ctrl-K Ctrl-S", "Ctrl-K Ctrl-S", "Ctrl+K Ctrl+S"],
		["Ctrl-K -", "Ctrl-K -", "Ctrl+K -"],
	])("reads %s", (shortcut, saved, shown) => {
		expect(stringifyShortcut(parseShortcut(shortcut))).toBe(saved);
		expect(formatShortcut(shortcut)).toBe(shown);
	});

	it.each([
		[
			"letter",
			{ key: "P", keyCode: 80, ctrlKey: true, shiftKey: true },
			"Ctrl-Shift-P",
		],
		[
			"symbol",
			{ key: "?", keyCode: 191, ctrlKey: true, shiftKey: true },
			"Ctrl-Shift-/",
		],
		[
			"symbol on another layout",
			{ key: "?", keyCode: 219, ctrlKey: true, shiftKey: true },
			"Ctrl-?",
		],
		[
			"pipe",
			{ key: "|", keyCode: 226, ctrlKey: true, shiftKey: true },
			"Ctrl-Shift-\\",
		],
		["other script", { key: "ы", keyCode: 83, ctrlKey: true }, "Ctrl-S"],
		["space", { key: " ", keyCode: 32, ctrlKey: true }, "Ctrl-Space"],
		["function key", { key: "F5", keyCode: 116 }, "F5"],
		["arrow", { key: "ArrowUp", keyCode: 38, altKey: true }, "Alt-ArrowUp"],
	])("records a %s", (_, event, expected) => {
		const stroke = readStroke({
			ctrlKey: false,
			altKey: false,
			shiftKey: false,
			metaKey: false,
			...event,
		});
		expect(stringifyShortcut([stroke])).toBe(expected);
	});

	it("records Cmd as Ctrl and Option characters as typed on iOS", () => {
		const command = { key: "s", keyCode: 83, metaKey: true };
		const option = { key: "ß", keyCode: 83, altKey: true };
		expect(readStroke(command)?.ctrl).toBeFalsy();
		platform.isIOS = true;
		try {
			expect(stringifyShortcut([readStroke(command)])).toBe("Ctrl-S");
			expect(readStroke(option)).toMatchObject({ alt: true, key: "ß" });
		} finally {
			platform.isIOS = false;
		}
	});

	it("ignores modifiers and keys that touch keyboards don't name", () => {
		for (const key of ["Control", "Shift", "Unidentified", "Dead"]) {
			expect(readStroke({ key })).toBeNull();
		}
		expect(readTypedKey("ab")).toEqual({ key: "b" });
		expect(readTypedKey("|")).toEqual({ key: "\\", shift: true });
		expect(readTypedKey("")).toBeNull();
	});

	it("finds shortcuts that can't work together", () => {
		expect(shortcutsCollide("Ctrl-Left", "Ctrl-ArrowLeft")).toBe(true);
		expect(shortcutsCollide("Ctrl-?", "Ctrl-Shift-/")).toBe(true);
		expect(shortcutsCollide("Ctrl-K", "Ctrl-K S")).toBe(true);
		expect(shortcutsCollide("Ctrl-K S", "Ctrl-K U")).toBe(false);
		expect(shortcutsCollide("Ctrl-=", "Ctrl-+")).toBe(false);
	});

	it("compares lists without their order or spelling", () => {
		expect(hasSameShortcuts("Ctrl-A|Alt-Up", "alt-arrowup|ctrl-a")).toBe(true);
		expect(hasSameShortcuts(null, "")).toBe(true);
		expect(hasSameShortcuts("Ctrl-A", null)).toBe(false);
	});
});

describe("binding list", () => {
	beforeEach(() => {
		commands.list = [
			command("save", "Save current file.", ["Ctrl-S"], { editorOnly: true }),
			command("palette", "Open palette", ["Ctrl-Shift-P", "F1"]),
			command("format", "Format", [["Ctrl-S", "save"]], {
				isPlugin: true,
				defaultKey: null,
			}),
			command("fold", "Fold", []),
		];
	});

	it("shows both sides of a conflict", () => {
		const bindings = getBindings();
		expect(bindings.map(({ title }) => title)).toEqual([
			"Fold",
			"Format",
			"Open palette",
			"Save current file",
		]);
		const { format, save, palette } = byName(bindings);
		expect(format).toMatchObject({
			group: "plugins",
			isChanged: true,
			hasConflict: true,
			shortcuts: [{ runsInstead: "Save current file", alsoUsedBy: [] }],
		});
		expect(save).toMatchObject({
			group: "editor",
			isChanged: false,
			hasConflict: true,
			shortcuts: [{ runsInstead: null, alsoUsedBy: ["Format"] }],
		});
		expect(palette).toMatchObject({ group: "app", hasConflict: false });
	});

	it("takes a reassigned shortcut from the commands that had it", () => {
		const bindings = getBindings();
		expect(getUsers(bindings, "Ctrl-Shift-P", "fold")).toHaveLength(1);
		expect(assignShortcut(bindings, "fold", "Ctrl-Shift-P")).toEqual({
			palette: "F1",
			fold: "Ctrl-Shift-P",
		});
		expect(assignShortcut(bindings, "format", "Ctrl-S", "Ctrl-S")).toEqual({
			save: null,
			format: "Ctrl-S",
		});
	});

	it("replaces a shortcut in place and drops one it repeats", () => {
		const bindings = getBindings();
		expect(assignShortcut(bindings, "palette", "F6", "Ctrl-Shift-P")).toEqual({
			palette: "F6|F1",
		});
		expect(assignShortcut(bindings, "palette", "F1", "Ctrl-Shift-P")).toEqual({
			palette: "F1",
		});
		expect(assignShortcut(bindings, "palette", "F6")).toEqual({
			palette: "Ctrl-Shift-P|F1|F6",
		});
		const { palette, save } = byName(bindings);
		expect(withoutShortcut(palette, "F1")).toBe("Ctrl-Shift-P");
		expect(withoutShortcut(save, "Ctrl-S")).toBeNull();
	});

	it.each([
		["", 4],
		["PALETTE open", 1],
		["ctrl+s", 2],
		["shift+ctrl+p", 1],
		['"Ctrl+S"', 2],
		['"Ctrl+Shift+P"', 1],
		["save ctrl+p", 0],
	])("searches for %s", (query, count) => {
		expect(getBindings().filter(createSearch(query))).toHaveLength(count);
	});
});

describe("shortcut recorder", () => {
	const strings = {
		cancel: "Cancel",
		"key-bindings:press-keys": "Press the keys",
		"key-bindings:needs-modifier": "Add Ctrl or Alt",
		"key-bindings:reassign": "Reassign",
		"key-bindings:reassign-note": "Used by {commands}",
		"key-bindings:add-second-key": "Add second",
		"key-bindings:remove-second-key": "Remove second",
	};
	let recorder;

	beforeEach(() => {
		document.body.replaceChildren();
		const globals = { tag, document, strings };
		const shortcutKeys = loadSourceModule(
			"src/pages/keyBindings/shortcutKeys.tsx",
			{ "./shortcuts": shortcuts },
			globals,
		);
		recorder = loadSourceModule(
			"src/pages/keyBindings/shortcutRecorder.tsx",
			{
				"lib/actionStack": { push: vi.fn(), remove: vi.fn() },
				"lib/restoreTheme": vi.fn(),
				"./keyPress": keyPress,
				"./shortcutKeys": shortcutKeys,
				"./shortcuts": shortcuts,
			},
			globals,
		).default;
	});

	it("records a pressed shortcut and saves it with Enter", async () => {
		const result = recorder({ title: "Fold", confirmText: "Save" });
		expect(confirmButton().disabled).toBe(true);
		press({ key: "Control", ctrlKey: true });
		press({ key: "k", keyCode: 75, ctrlKey: true });
		expect(shown()).toBe("CtrlK");
		press({ key: "Enter", keyCode: 13 });
		await expect(result).resolves.toBe("Ctrl-K");
	});

	it("builds a shortcut by touch and warns before taking one", async () => {
		const result = recorder({
			title: "Fold",
			confirmText: "Save",
			getUsers: (shortcut) => (shortcut === "Ctrl-B" ? ["Toggle sidebar"] : []),
		});
		type("b");
		expect(note()).toBe("Add Ctrl or Alt");
		expect(confirmButton().disabled).toBe(true);
		document.querySelector('[data-modifier="ctrl"]').click();
		expect(note()).toBe("Used by Toggle sidebar");
		expect(confirmButton().textContent).toBe("Reassign");
		type("g");
		expect(note()).toBe("");
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-G");
	});

	it("records a second key press, which can be a plain key", async () => {
		const result = recorder({
			title: "Fold",
			confirmText: "Save",
			shortcut: "Ctrl-K",
		});
		document.querySelector(".second-key").click();
		expect(confirmButton().disabled).toBe(true);
		press({ key: "s", keyCode: 83 });
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-K S");
	});

	it("returns nothing when it is cancelled", async () => {
		const result = recorder({ title: "Fold", confirmText: "Save" });
		press({ key: "Escape", keyCode: 27 });
		await expect(result).resolves.toBeNull();
	});

	function press(event) {
		const input = document.querySelector("input");
		const keydown = new Event("keydown", { bubbles: true, cancelable: true });
		input.dispatchEvent(Object.assign(keydown, event));
	}

	function type(data) {
		const input = document.querySelector("input");
		input.dispatchEvent(Object.assign(new Event("input"), { data }));
	}

	function confirmButton() {
		return document.querySelector(".button-container button:last-child");
	}

	function note() {
		return document.querySelector(".recorder-note").textContent.trim();
	}

	function shown() {
		return document.querySelector(".strokes").textContent.trim();
	}
});

function command(name, description, keys, options = {}) {
	const list = keys.map((key) => (Array.isArray(key) ? key : [key, null]));
	return {
		name,
		description,
		defaultKey: list.map(([key]) => key).join("|") || null,
		editorOnly: false,
		isPlugin: false,
		shortcuts: list.map(([key, shadowedBy]) => ({ key, shadowedBy })),
		...options,
	};
}

function byName(bindings) {
	return Object.fromEntries(bindings.map((binding) => [binding.name, binding]));
}
