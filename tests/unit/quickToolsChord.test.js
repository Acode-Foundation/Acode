import { finishChord, startChord } from "handlers/quickToolsChord";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { executeCommand } = vi.hoisted(() => ({
	executeCommand: vi.fn(() => true),
}));
vi.mock("cm/commandRegistry", () => ({
	executeCommand,
	getCommandKeyBindings: () =>
		Object.entries({
			openKeyBindings: ["F1", "Ctrl-K Ctrl-S"],
			foldCode: ["Ctrl-K U"],
			unfoldCode: ["Ctrl-K Shift-U"],
			find: ["Ctrl-K F"],
			moveUp: ["Ctrl-K Up"],
			completion: ["Ctrl-Space C"],
			saveFile: ["Ctrl-S"],
			unset: [],
		}).map(([name, keys]) => ({
			name,
			shortcuts: keys.map((key) => ({ key, shadowedBy: null })),
		})),
}));

vi.mock("lib/platform", () => ({ default: { isIOS: false } }));

const view = {};
const ctrl = { ctrlKey: true };

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("editorManager", { activeFile: { id: "first" } });
	executeCommand.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it.each([
	["s", ctrl, "openKeyBindings"],
	["u", undefined, "foldCode"],
	["U", undefined, "unfoldCode"],
	["F", undefined, "find"],
	["ArrowUp", {}, "moveUp"],
])("runs a chord that ends with %s", (key, modifiers, name) => {
	expect(startChord(view, "k", ctrl)).toBe(true);
	expect(finishChord(view, key, modifiers)).toBe(true);
	expect(executeCommand).toHaveBeenCalledExactlyOnceWith(name, view);
	expect(finishChord(view, key, modifiers)).toBe(false);
});

it("leaves other key presses alone", () => {
	expect(startChord(view, "s", ctrl)).toBe(false);
	expect(startChord(view, " ", ctrl)).toBe(false);
	expect(finishChord(view, "s", ctrl)).toBe(false);

	startChord(view, "k", ctrl);
	expect(finishChord(view, "x", {})).toBe(false);
	expect(finishChord(view, "u", {})).toBe(false);

	startChord(view, "k", ctrl);
	expect(finishChord({}, "u", {})).toBe(false);

	startChord(view, "k", ctrl);
	editorManager.activeFile = { id: "second" };
	expect(finishChord(view, "u")).toBe(false);

	startChord(view, "k", ctrl);
	vi.advanceTimersByTime(4001);
	expect(finishChord(view, "u", {})).toBe(false);
	expect(executeCommand).not.toHaveBeenCalled();
});
