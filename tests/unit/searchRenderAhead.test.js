// @vitest-environment happy-dom

import renderAhead from "sidebarApps/searchInFiles/renderAhead";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

const SCREEN_HEIGHT = 600;
let view;

afterEach(() => view?.destroy());

describe("renderAhead", () => {
	it("prepares more rows below while scrolling down and above while scrolling up", () => {
		const before = spareRows(createView(), 20000);
		view.destroy();
		renderAhead(createView());

		const down = spareRows(view, 20000);
		const up = spareRows(view, 10000);

		expect(down.below).toBeGreaterThan(before.below * 2);
		expect(down.above).toBeLessThan(before.above);
		expect(up.above).toBeGreaterThan(before.above * 2);
		expect(up.below).toBeLessThan(before.below);
	});

	it("restores the visible range and keeps the default split at the top", () => {
		const atTop = spareRows(createView(), 0);
		view.destroy();
		renderAhead(createView());

		spareRows(view, 20000);
		expect(view.viewState.pixelViewport.bottom).toBe(20000 + SCREEN_HEIGHT);
		expect(spareRows(view, 0)).toEqual(atTop);
	});

	it("leaves the view alone when the CodeMirror internals are missing", () => {
		expect(() => renderAhead({})).not.toThrow();
		expect(() => renderAhead({ viewState: {} })).not.toThrow();
	});
});

function createView() {
	const doc = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join("\n");
	view = new EditorView({
		state: EditorState.create({ doc }),
		parent: document.body,
	});
	return view;
}

function spareRows({ viewState, state }, top) {
	const bottom = top + SCREEN_HEIGHT;
	viewState.pixelViewport = { left: 0, right: 200, top, bottom };
	const { from, to } = viewState.getViewport(0, null);
	const { lineHeight } = viewState.heightOracle;
	return {
		above: Math.round(top / lineHeight) - state.doc.lineAt(from).number,
		below: state.doc.lineAt(to).number - Math.round(bottom / lineHeight),
	};
}
