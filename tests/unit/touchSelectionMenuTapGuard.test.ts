// @vitest-environment happy-dom

import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import createTouchSelectionMenu from "cm/touchSelectionMenu";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("lib/selectionMenu", () => ({ default: () => [] }));
vi.mock("cm/lsp/clientLoader", () => ({ getAllLspPlugins: () => [] }));

const views: EditorView[] = [];

afterEach(() => {
	vi.useRealTimers();
	while (views.length) views.pop()?.destroy();
	document.body.replaceChildren();
});

describe("touch selection menu tap guard", () => {
	it("restores a selection that WebKit's native tap changes during a menu press", () => {
		const { view, menu } = createMenu();
		pressMenu(menu);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it("keeps guarding after a release that implicitly loses pointer capture", () => {
		const { view, menu } = createMenu();
		pressMenu(menu, ["pointerdown", "pointerup", "lostpointercapture"]);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it.each([
		"pointercancel",
		"lostpointercapture",
	])("drops the guard when a press ends with %s before release", (type) => {
		const { view, menu } = createMenu();
		pressMenu(menu, ["pointerdown", type]);

		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("expires a press that never reports its end", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu();
		pressMenu(menu, ["pointerdown"]);
		vi.advanceTimersByTime(1600);

		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("leaves later selection changes alone once the tap has settled", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu();
		pressMenu(menu);
		vi.advanceTimersByTime(400);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 3, to: 3 });
	});

	it("never restores a selection after the document changed", () => {
		const { view, menu } = createMenu();
		pressMenu(menu);

		view.dispatch({
			changes: { from: 0, to: 5 },
			selection: { anchor: 0 },
		});
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.doc.toString()).toBe(" beta");
		expect(view.state.selection.main).toMatchObject({ from: 0, to: 0 });
	});
});

function createMenu() {
	const state = EditorState.create({
		doc: "alpha beta",
		selection: EditorSelection.range(0, 5),
	});
	const view = new EditorView({ state, parent: document.body });
	views.push(view);
	const menu = createTouchSelectionMenu(view, { container: document.body });
	return { view, menu };
}

function pressMenu(
	menu: ReturnType<typeof createTouchSelectionMenu>,
	types = ["pointerdown", "pointerup"],
) {
	for (const type of types) {
		menu.$menu.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				pointerId: 1,
				pointerType: "touch",
			}),
		);
	}
}
