// @vitest-environment happy-dom
import { autocompletion, completionStatus } from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import createBaseExtensions from "cm/baseExtensions";
import { afterEach, expect, it, vi } from "vitest";

const views: EditorView[] = [];

afterEach(() => {
	while (views.length) views.pop()?.destroy();
});

it("runs the user's Ctrl-Space shortcut instead of opening suggestions", () => {
	const run = vi.fn(() => true);
	const view = createEditor(keymap.of([{ key: "Ctrl-Space", run }]));
	pressCtrlSpace(view);
	expect(run).toHaveBeenCalledOnce();
	expect(completionStatus(view.state)).toBeNull();
});

it("opens suggestions with Ctrl-Space by default", () => {
	const view = createEditor([]);
	pressCtrlSpace(view);
	expect(completionStatus(view.state)).toBe("pending");
});

function createEditor(shortcuts: Extension): EditorView {
	const view = new EditorView({
		state: EditorState.create({
			extensions: [
				createBaseExtensions(),
				shortcuts,
				autocompletion({
					defaultKeymap: false,
					override: [() => new Promise(() => {})],
				}),
			],
		}),
	});
	views.push(view);
	return view;
}

function pressCtrlSpace(view: EditorView): void {
	const event = new KeyboardEvent("keydown", { key: " ", ctrlKey: true });
	runScopeHandlers(view, event, "editor");
}
