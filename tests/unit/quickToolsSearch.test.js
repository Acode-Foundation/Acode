// @vitest-environment happy-dom
import { highlightSelectionMatches, search } from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import searchMatchHighlighter from "cm/searchMatchHighlighter";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("components/quickTools", () => {
	const $footer = document.createElement("footer");
	const $row1 = document.createElement("div");
	const $row2 = document.createElement("div");
	$footer.append($row1, $row2);
	return {
		default: {
			$footer,
			$row1,
			$row2,
			$searchRow1: document.createElement("div"),
			$searchRow2: document.createElement("div"),
			$searchInput: { el: document.createElement("input"), value: "" },
			$replaceInput: { el: document.createElement("input"), value: "" },
			$toggler: document.createElement("button"),
			$searchPos: document.createElement("span"),
			$searchTotal: document.createElement("span"),
			$input: document.createElement("input"),
		},
	};
});
vi.mock("lib/settings", () => ({
	default: { value: { search: {} }, on: vi.fn(), update: vi.fn() },
}));
vi.mock("cm/commandRegistry", () => ({
	executeCommand: vi.fn(),
	getRegisteredCommands: () => [],
}));
vi.mock("settings/searchSettings", () => ({ default: vi.fn() }));
vi.mock("utils/keyboardEvent", () => ({
	default: (type, init) => new KeyboardEvent(type, init),
}));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("lib/editorFile", () => ({ syncQuickToolsVisibility: vi.fn() }));
vi.mock("components/quickTools/items", () => ({ description: {} }));
vi.mock("components/tooltip", () => ({
	hideTooltip: vi.fn(),
	showTooltip: vi.fn(),
}));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("cm/editorReadOnly", () => ({ focusEditorIfEditable: vi.fn() }));

const views = [];

afterEach(() => {
	while (views.length) views.pop().destroy();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
	vi.resetModules();
});

describe("quick tools search", () => {
	it("keeps the current regex match while typing through an invalid pattern", async () => {
		const { editor, typeSearch } = await openSearch("x.y x", true);

		typeSearch("x\\.");

		expect(selectedText(editor)).toBe("x.");
		expect(editor.state.selection.main.from).toBe(0);
		expect(editor.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
	});

	it("does not collapse another file's selection with a remembered query", async () => {
		const { editor, manager, typeSearch } = await openSearch("foo bar foo");
		typeSearch("foo");
		expect(selectedText(editor)).toBe("foo");

		editor.setState(createState("foo baz"));
		editor.dispatch({ selection: EditorSelection.single(0, 3) });
		manager.activeFile = { type: "editor" };
		typeSearch("qq");

		expect(selectedText(editor)).toBe("foo");
		expect(editor.state.selection.main.from).toBe(0);
	});
});

async function openSearch(doc, regExp = false) {
	const editor = new EditorView({
		state: createState(doc),
		parent: document.body,
	});
	views.push(editor);
	const manager = { activeFile: { type: "editor" }, editor, on() {} };
	vi.stubGlobal("editorManager", manager);
	vi.stubGlobal("root", document.body);
	const { default: settings } = await import("lib/settings");
	settings.value.search = { regExp };
	const { default: quickTools } = await import("components/quickTools");
	const { default: actions } = await import("handlers/quickTools");
	actions("search");

	const typeSearch = (text) => {
		const { $searchInput } = quickTools;
		for (let length = 1; length <= text.length; length++) {
			$searchInput.value = text.slice(0, length);
			$searchInput.el.value = $searchInput.value;
			$searchInput.el.oninput();
		}
	};
	return { editor, manager, typeSearch };
}

function createState(doc) {
	return EditorState.create({
		doc,
		extensions: [
			EditorState.allowMultipleSelections.of(true),
			search(),
			searchMatchHighlighter,
			highlightSelectionMatches(),
		],
	});
}

function selectedText(editor) {
	const { from, to } = editor.state.selection.main;
	return editor.state.sliceDoc(from, to);
}
