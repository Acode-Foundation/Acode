import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, it, vi } from "vitest";
import * as colorRegex from "../../src/utils/color/regex";
import { loadSourceModule } from "../helpers/loadSourceModule";

const PICKED = "#00ff00";

it("edits the pane whose selection menu ran insert-color", async () => {
	const active = pane("a { color: red; }", 12);
	const split = pane("b { background: #123456; }", 18);
	const { commands } = setup(active);

	await commands["insert-color"](split);

	expect(split.state.doc.toString()).toBe(`b { background: ${PICKED}; }`);
	expect(active.state.doc.toString()).toBe("a { color: red; }");
});

it("uses the active editor when no view is given", async () => {
	const active = pane("a { color: red; }", 12);
	const { commands, editorManager } = setup(active);
	editorManager.editor = active;

	await commands["insert-color"]();

	expect(active.state.doc.toString()).toBe(`a { color: ${PICKED}; }`);
});

it("passes the menu's view to insert-color", () => {
	const view = pane("a { color: red; }", 12);
	const exec = vi.fn();
	const { default: selectionMenu } = loadSourceModule(
		"src/lib/selectionMenu.js",
		{
			"cm/editorReadOnly": {},
			"lib/settings": { __esModule: true, default: { get() {} } },
			"utils/color/regex": colorRegex,
		},
		{ acode: { exec }, tag: () => ({}) },
	);

	selectionMenu({ view })
		.find((item) => item.id === "insert-color")
		.onclick();

	expect(exec).toHaveBeenCalledWith("insert-color", view);
});

function setup(active) {
	const editorManager = {
		editor: active,
		activeFile: { focused: false },
	};
	const dependencies = Object.fromEntries(
		[
			"fileSystem",
			"@codemirror/commands",
			"components/sidebar",
			"components/terminal/loader",
			"dialogs/confirm",
			"dialogs/loader",
			"dialogs/prompt",
			"dialogs/select",
			"handlers/quickTools",
			"lib/recents",
			"utils/helpers",
			"utils/Url",
			"./checkFiles",
			"./config",
			"palettes/changeMode",
			"palettes/commandPalette",
			"palettes/findFile",
			"./editorFile",
			"./lazyImports",
			"./openFile",
			"./openFolder",
			"./pinShortcut",
			"./platform",
			"./runLazily",
			"./saveState",
			"./settings",
			"./showFileInfo",
		].map((id) => [id, {}]),
	);
	const { default: commands } = loadSourceModule(
		"src/lib/commands.js",
		{
			...dependencies,
			"cm/editorReadOnly": { focusEditorIfEditable() {} },
			"dialogs/color": { __esModule: true, default: async () => PICKED },
			"utils/color/regex": colorRegex,
		},
		{ editorManager, strings: {} },
	);
	return { commands, editorManager };
}

function pane(doc, cursor) {
	const view = {
		state: EditorState.create({
			doc,
			selection: EditorSelection.cursor(cursor),
		}),
		contentDOM: { blur() {} },
		dispatch(spec) {
			view.state = view.state.update(spec).state;
		},
	};
	return view;
}
