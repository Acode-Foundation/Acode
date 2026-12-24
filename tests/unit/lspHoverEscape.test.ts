// @vitest-environment happy-dom

import { simplifySelection } from "@codemirror/commands";
import { EditorSelection, EditorState } from "@codemirror/state";
import {
	activateHover,
	EditorView,
	hasHoverTooltips,
	hoverTooltip,
	keymap,
} from "@codemirror/view";
import { hoverTooltips } from "cm/lsp/tooltipExtensions";
import { runQuickToolKey } from "cm/quickToolsNavigation";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("components/referencesPanel/utils", () => ({
	navigateToReference: vi.fn(),
}));

vi.mock("utils/keyboardEvent", () => ({
	default: (type: string, init: KeyboardEventInit) =>
		new KeyboardEvent(type, init),
}));

const views: EditorView[] = [];

afterEach(() => {
	views.splice(0).forEach((view) => view.destroy());
	document.body.replaceChildren();
});

test("quick tools Esc closes an open hover", async () => {
	const view = await createViewWithHover();
	expect(runQuickToolKey(view, 27)).toBe(true);
	expect(hasHoverTooltips(view.state)).toBe(false);
});

test("a hardware Escape closes an open hover", async () => {
	const view = await createViewWithHover();
	view.contentDOM.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "Escape",
			keyCode: 27,
			bubbles: true,
			cancelable: true,
		}),
	);
	expect(hasHoverTooltips(view.state)).toBe(false);
});

test("Escape keeps the selection while closing a hover", async () => {
	const view = await createViewWithHover(EditorSelection.range(0, 3));
	runQuickToolKey(view, 27);
	expect(view.state.selection.main.empty).toBe(false);
});

test("Escape without a hover runs the next binding", () => {
	const view = createView(EditorSelection.range(0, 3));
	expect(runQuickToolKey(view, 27)).toBe(true);
	expect(view.state.selection.main.empty).toBe(true);
});

async function createViewWithHover(selection = EditorSelection.cursor(0)) {
	const view = createView(selection);
	activateHover(view, 1, 1);
	await vi.waitFor(() => expect(hasHoverTooltips(view.state)).toBe(true));
	return view;
}

function createView(selection: EditorSelection) {
	const view = new EditorView({
		parent: document.body.appendChild(document.createElement("div")),
		state: EditorState.create({
			doc: "foo bar",
			selection,
			extensions: [
				hoverTooltips(),
				hoverTooltip(() => ({
					pos: 0,
					end: 3,
					create: () => ({ dom: document.createElement("div") }),
				})),
				keymap.of([{ key: "Escape", run: simplifySelection }]),
			],
		}),
	});
	views.push(view);
	return view;
}
