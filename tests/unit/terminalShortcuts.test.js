import findTerminalShortcut, {
	parseTerminalShortcuts,
} from "components/terminal/terminalShortcuts";
import { expect, it } from "vitest";

const shortcuts = parseTerminalShortcuts({
	block: { key: "Ctrl-Shift-/" },
	digit: { key: "Alt-Shift-9" },
	symbol: { key: "Ctrl-/" },
	space: { key: "Ctrl-Space" },
	save: { key: "F9|Ctrl-S" },
	symbolWithShift: { key: "Ctrl-Shift-:" },
	minus: { key: "Ctrl-Shift--" },
	chord: { key: "Ctrl-K Ctrl-U" },
	editor: { key: "Ctrl-D", editorOnly: true },
	unset: { key: null },
});

it.each([
	["Shift with a symbol", { key: "?", keyCode: 191, shiftKey: true }, "block"],
	[
		"a symbol that needs Shift",
		{ key: "/", keyCode: 55, shiftKey: true },
		"symbol",
	],
	[
		"a symbol saved with its Shift",
		{ key: ":", keyCode: 186, shiftKey: true },
		"symbolWithShift",
	],
	["Space", { key: " ", keyCode: 32 }, "space"],
	["another script", { key: "ы", keyCode: 83 }, "save"],
	["an underscore", { key: "_", keyCode: 189, shiftKey: true }, "minus"],
	["the end of a chord", { key: "u", keyCode: 85 }, undefined],
	["an editor shortcut", { key: "d", keyCode: 68 }, undefined],
	["a letter with Shift", { key: "S", keyCode: 83, shiftKey: true }, undefined],
])("finds the shortcut for Ctrl and %s", (_, press, name) => {
	expect(find({ ctrlKey: true, ...press })).toBe(name);
});

it("finds the shortcut for Alt, Shift and a digit", () => {
	const press = { key: "(", keyCode: 57, altKey: true, shiftKey: true };
	expect(find(press)).toBe("digit");
});

function find(press) {
	const event = {
		ctrlKey: false,
		altKey: false,
		shiftKey: false,
		metaKey: false,
		...press,
	};
	return findTerminalShortcut(shortcuts, event)?.name;
}
