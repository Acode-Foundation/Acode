// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { toCodeMirrorKey } from "cm/keyBindingUtils";
import tag from "html-tag-js";
import defaultKeyBindings from "lib/keyBindings";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");
const platform = vi.hoisted(() => ({ isIOS: false }));
vi.mock("lib/platform", () => ({ default: platform }));

const commands = vi.hoisted(() => ({ list: [], update: null }));
vi.mock("cm/commandRegistry", () => ({
	getCommandKeyBindings: () => commands.list,
	updateKeyBindings: (getChanges) => commands.update(getChanges),
}));
vi.mock("utils/helpers", () => ({ default: { error: vi.fn() } }));
vi.mock("pages/keyBindings/shortcutRecorder", () => ({ default: vi.fn() }));

import bindingActions from "pages/keyBindings/bindingActions";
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
			{ key: "|", keyCode: 220, ctrlKey: true, shiftKey: true },
			"Ctrl-Shift-\\",
		],
		["pipe without Shift", { key: "|", keyCode: 192, ctrlKey: true }, "Ctrl-`"],
		[
			"symbol that needs Shift only on another layout",
			{ key: "/", keyCode: 55, ctrlKey: true, shiftKey: true },
			"Ctrl-/",
		],
		[
			"digit that needs Shift on another layout",
			{ key: "1", keyCode: 49, ctrlKey: true, shiftKey: true },
			"Ctrl-1",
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
			const shortcut = stringifyShortcut([readStroke(option)]);
			expect(shortcut).toBe("Alt-ß");
			expect(formatShortcut(shortcut)).toBe("Alt+ß");
			expect(toCodeMirrorKey(shortcut)).toBe("Alt-ß");
		} finally {
			platform.isIOS = false;
		}
	});

	it.each([
		["s", 83, false, "Ctrl-K S"],
		["S", 83, true, "Ctrl-K Shift-S"],
		["/", 191, false, "Ctrl-K /"],
		["?", 191, true, "Ctrl-K ?"],
		["ы", 83, false, "Ctrl-K ы"],
		["Ы", 83, true, "Ctrl-K Ы"],
	])("records a second key %s that runs in the editor", (...args) => {
		const [key, keyCode, shiftKey, expected] = args;
		const event = { key, keyCode, shiftKey };
		const shortcut = stringifyShortcut([
			...parseShortcut("Ctrl-K"),
			readStroke({ ctrlKey: false, altKey: false, metaKey: false, ...event }),
		]);
		expect(shortcut).toBe(expected);

		const run = vi.fn(() => true);
		const extensions = keymap.of([{ key: toCodeMirrorKey(shortcut), run }]);
		const view = new EditorView({ state: EditorState.create({ extensions }) });
		const press = (init) =>
			runScopeHandlers(view, new KeyboardEvent("keydown", init), "editor");
		const isMac = /Mac/.test(navigator.platform);
		press({ key: "k", keyCode: 75, ctrlKey: !isMac, metaKey: isMac });
		press(event);
		expect(run).toHaveBeenCalledOnce();
		view.destroy();
	});

	it("ignores modifiers and keys that touch keyboards don't name", () => {
		for (const key of ["Control", "Shift", "Unidentified", "Dead"]) {
			expect(readStroke({ key })).toBeNull();
		}
		expect(readTypedKey("ab")).toEqual({ key: "b" });
		expect(readTypedKey("|")).toEqual({ key: "\\", shift: true });
		expect(readTypedKey("")).toBeNull();
		expect(readTypedKey("\u3000")).toBeNull();
		expect(readStroke({ key: "\u00a0", altKey: true })).toBeNull();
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
		expect(withoutShortcut(bindings, "palette", "F1")).toEqual({
			palette: "Ctrl-Shift-P",
		});
		expect(withoutShortcut(bindings, "save", "Ctrl-S")).toEqual({ save: null });
		expect(withoutShortcut(bindings, "removed", "Ctrl-S")).toEqual({});
	});

	it("marks two spellings of one key press as a conflict", () => {
		commands.list = [
			command("comment", "Toggle comment", ["Ctrl-Shift-/"]),
			command("help", "Help", ["Ctrl-?"]),
			command("zoom", "Zoom", ["Ctrl-+", "Ctrl-="]),
		];
		const { comment, help, zoom } = byName(getBindings());
		expect(comment.shortcuts).toEqual([
			{ key: "Ctrl-Shift-/", runsInstead: "Help", alsoUsedBy: [] },
		]);
		expect(help.shortcuts).toEqual([
			{ key: "Ctrl-?", runsInstead: null, alsoUsedBy: ["Toggle comment"] },
		]);
		expect(zoom.hasConflict).toBe(false);
	});

	it("has no conflicts between the default shortcuts", () => {
		commands.list = Object.entries(defaultKeyBindings).map(([name, binding]) =>
			command(name, name, binding.key?.split("|") ?? []),
		);
		const conflicts = getBindings().filter(({ hasConflict }) => hasConflict);
		expect(conflicts.map(({ name }) => name)).toEqual([]);
	});

	it("removes shortcuts quickly one after another", async () => {
		commands.list = [command("fold", "Fold", ["F1", "F2"])];
		let saved = Promise.resolve();
		commands.update = (getChanges) => {
			saved = saved.then(() => {
				const keys = getChanges().fold?.split("|") ?? [];
				commands.list = [command("fold", "Fold", keys)];
			});
			return saved;
		};
		const [shown] = getBindings();
		const actions = bindingActions(vi.fn());
		actions.remove(shown, "F1");
		actions.remove(shown, "F2");
		await saved;
		expect(getBindings()[0].shortcuts).toEqual([]);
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

	it("finds a shortcut by any spelling of its key press", () => {
		commands.list = [
			command("zoom", "Zoom", ["Ctrl-+", "Ctrl-="]),
			command("comment", "Toggle comment", ["Ctrl-Shift-/"]),
			command("chord", "Chord", ["Ctrl-? Ctrl-Up"]),
		];
		const find = (shortcut) =>
			getBindings()
				.filter(createSearch(`"${formatShortcut(shortcut)}"`))
				.map(({ name }) => name);
		expect(find("Ctrl-Shift-=")).toEqual(["zoom"]);
		expect(find("Ctrl-?")).toEqual(["chord", "comment"]);
		expect(find("Ctrl-Shift-/ Ctrl-Up")).toEqual(["chord"]);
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

	it("offers no second key after a key of the editor", async () => {
		const result = recorder({ title: "Fold", confirmText: "Save" });
		press({ key: " ", keyCode: 32, ctrlKey: true });
		expect(document.querySelector(".second-key").disabled).toBe(true);
		expect(confirmButton().disabled).toBe(false);
		press({ key: "k", keyCode: 75, ctrlKey: true });
		expect(document.querySelector(".second-key").disabled).toBe(false);
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-K");
	});

	it("keeps Shift only for the key it was pressed with", async () => {
		const result = recorder({
			title: "Fold",
			confirmText: "Save",
			shortcut: "Ctrl-K",
		});
		document.querySelector(".second-key").click();
		press({ key: "S", keyCode: 83, shiftKey: true });
		expect(shown()).toBe("CtrlKShiftS");
		press({ key: "a", keyCode: 65 });
		expect(shown()).toBe("CtrlKA");
		document.querySelector('[data-modifier="shift"]').click();
		press({ key: "b", keyCode: 66 });
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-K Shift-B");
	});

	it("keeps modifiers only for the key they were pressed with", async () => {
		const result = recorder({
			title: "Fold",
			confirmText: "Save",
			shortcut: "Ctrl-K",
		});
		document.querySelector(".second-key").click();
		press({ key: "S", keyCode: 83, ctrlKey: true, shiftKey: true });
		expect(shown()).toBe("CtrlKCtrlShiftS");
		press({ key: "u", keyCode: 85 });
		expect(shown()).toBe("CtrlKU");
		press({ key: "s", keyCode: 83, altKey: true });
		type("u");
		expect(shown()).toBe("CtrlKU");
		document.querySelector('[data-modifier="alt"]').click();
		press({ key: "b", keyCode: 66 });
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-K Alt-B");
	});

	it("keeps the modifiers of the shortcut it opened with", async () => {
		const result = recorder({
			title: "Fold",
			confirmText: "Save",
			shortcut: "Ctrl-Shift-P",
		});
		press({ key: "u", keyCode: 85 });
		confirmButton().click();
		await expect(result).resolves.toBe("Ctrl-Shift-U");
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
		return document.querySelector(".strokes").textContent.replace(/\s/g, "");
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
