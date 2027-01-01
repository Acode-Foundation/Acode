import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

it("lists the recent commands first, the last used one on top", () => {
	const { names } = setup(["save", "removed", "open"]);

	expect(names()).toEqual(["save", "open", "find", "close"]);
});

it("moves a command that runs again to the top of the recent ones", () => {
	const { run, recent } = setup(["save", "open"]);

	run("open");

	expect(recent()).toEqual(["open", "save"]);
});

it("keeps every recent command when a full list gets one of them again", () => {
	const commands = Array.from({ length: 11 }, (_, index) => `command${index}`);
	const { run, recent } = setup(commands);

	run("command3");

	expect(recent()).toHaveLength(11);
	expect(new Set(recent())).toEqual(new Set(commands));
});

it("finds commands by title, shortcut and name, not by the recent badge", () => {
	const { hints } = setup(["save"]);

	expect(hints()[0].search).toBe("Title of save Ctrl-save save");
});

function setup(recentCommands) {
	const storage = { recentlyUsedCommands: JSON.stringify(recentCommands) };
	const palette = vi.fn();
	const { default: commandPalette } = loadSourceModule(
		"src/palettes/commandPalette/index.js",
		{
			"cm/commandRegistry": {
				executeCommand: () => true,
				getRegisteredCommands: () =>
					["find", "open", "close", "save"].map((name) => ({
						name,
						description: `Title of ${name}`,
						key: `Ctrl-${name}|Cmd-${name}`,
					})),
			},
			"cm/editorReadOnly": { focusEditorIfEditable: vi.fn() },
			"components/palette": asDefault(palette),
			"utils/helpers": asDefault({ parseJSON: JSON.parse }),
			"../paletteItem": asDefault(({ title }) => title),
		},
		{
			editorManager: {},
			localStorage: {
				getItem: (key) => storage[key],
				setItem: (key, value) => {
					storage[key] = value;
				},
			},
			strings: { "recently used": "Recently used" },
		},
	);
	commandPalette();
	const [hints, run] = palette.mock.calls[0];

	return {
		hints,
		run,
		names: () => Array.from(hints(), ({ value }) => value),
		recent: () => JSON.parse(storage.recentlyUsedCommands),
	};
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
