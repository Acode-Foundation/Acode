// @vitest-environment happy-dom

import {
	EditorSelection,
	EditorState,
	type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import createTouchSelectionMenu from "cm/touchSelectionMenu";
import { afterEach, describe, expect, it, vi } from "vitest";

const menuItems = vi.hoisted(() => ({ list: [] as unknown[] }));
const platform = vi.hoisted(() => ({ isIOS: true }));

vi.mock("lib/selectionMenu", () => ({ default: () => menuItems.list }));
vi.mock("cm/lsp/clientLoader", () => ({ getAllLspPlugins: () => [] }));
vi.mock("lib/platform", () => ({ default: platform }));

const views: EditorView[] = [];

afterEach(() => {
	menuItems.list = [];
	platform.isIOS = true;
	vi.useRealTimers();
	while (views.length) views.pop()?.destroy();
	document.body.replaceChildren();
});

describe("touch selection menu tap guard", () => {
	it("restores a selection that WebKit's native tap changes during a menu press", () => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it("leaves selection changes alone outside iOS, where no native tap runs", () => {
		platform.isIOS = false;
		const { view, menu } = createMenu();
		pressMenu(menu.$menu);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 3, to: 3 });
	});

	it("stops guarding menu presses once destroyed", () => {
		const { view, menu } = createMenu();
		const $menu = menu.$menu;
		menu.destroy();
		pressMenu($menu);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 3, to: 3 });
	});

	it("keeps guarding after a release that implicitly loses pointer capture", () => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu, ["pointerdown", "pointerup", "lostpointercapture"]);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it.each([
		"pointercancel",
		"lostpointercapture",
	])("drops the guard when a press ends with %s before release", (type) => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu, ["pointerdown", type]);

		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("restores the selection behind a tap WebKit reports only with a late mousedown", () => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu, ["pointerdown", "pointercancel"]);

		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });
		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });

		menu.$menu.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);
		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });
		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it("leaves a cancelled press alone when a late mousedown comes after the guard expires", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu();
		pressMenu(menu.$menu, ["pointerdown", "pointercancel"]);
		view.dispatch({ selection: { anchor: 9 } });
		vi.advanceTimersByTime(1600);

		menu.$menu.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("expires a press that never reports its end", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu();
		pressMenu(menu.$menu, ["pointerdown"]);
		vi.advanceTimersByTime(1600);

		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("keeps the selection a menu action makes while it runs", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu([EditorState.readOnly.of(true)]);
		menuItems.list = [
			{
				id: "select-all",
				mode: "all",
				readOnly: true,
				label: "Select all",
				text: "Select all",
				onclick: () => {
					view.dispatch({
						selection: { anchor: 0, head: view.state.doc.length },
					});
					menu.setSelection(true);
				},
			},
		];
		vi.spyOn(view, "coordsAtPos").mockReturnValue({
			left: 0,
			right: 10,
			top: 0,
			bottom: 10,
		});
		menu.setMenu(true);
		vi.advanceTimersByTime(500);
		const button = menu.$menu.querySelector("button");
		expect(button).not.toBeNull();

		pressMenu(button as HTMLElement, ["pointerdown", "pointerup", "touchend"]);
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 10 });
	});

	it.each([
		["pointerdown", () => new PointerEvent("pointerdown", { bubbles: true })],
		[
			"keydown",
			() => new KeyboardEvent("keydown", { bubbles: true, key: "ArrowLeft" }),
		],
	])("ends the guard when the editor gets a new %s", (_, createEvent) => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu);

		view.contentDOM.dispatchEvent(createEvent());
		view.dispatch({ selection: { anchor: 9 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 9, to: 9 });
	});

	it("keeps guarding through a second press on the menu", () => {
		const { view, menu } = createMenu();
		document.body.append(menu.$menu);
		pressMenu(menu.$menu);
		menu.$menu.dispatchEvent(
			new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }),
		);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 0, to: 5 });
	});

	it("leaves later selection changes alone once the tap has settled", () => {
		vi.useFakeTimers();
		const { view, menu } = createMenu();
		pressMenu(menu.$menu);
		vi.advanceTimersByTime(400);

		view.dispatch({ selection: { anchor: 3 } });
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.selection.main).toMatchObject({ from: 3, to: 3 });
	});

	it("never restores a selection after the document changed", () => {
		const { view, menu } = createMenu();
		pressMenu(menu.$menu);

		view.dispatch({
			changes: { from: 0, to: 5 },
			selection: { anchor: 0 },
		});
		menu.onStateChanged({ selectionChanged: true });

		expect(view.state.doc.toString()).toBe(" beta");
		expect(view.state.selection.main).toMatchObject({ from: 0, to: 0 });
	});
});

function createMenu(extensions: Extension[] = []) {
	const state = EditorState.create({
		doc: "alpha beta",
		selection: EditorSelection.range(0, 5),
		extensions,
	});
	const view = new EditorView({ state, parent: document.body });
	views.push(view);
	const menu = createTouchSelectionMenu(view, { container: document.body });
	return { view, menu };
}

function pressMenu(target: HTMLElement, types = ["pointerdown", "pointerup"]) {
	for (const type of types) {
		target.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				pointerId: 1,
				pointerType: "touch",
			}),
		);
	}
}
