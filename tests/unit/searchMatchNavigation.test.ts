// @vitest-environment happy-dom

import {
	highlightSelectionMatches,
	SearchQuery,
	search,
	setSearchQuery,
} from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import searchMatchHighlighter from "cm/searchMatchHighlighter";
import findSearchMatch, {
	selectionMatchesQuery,
} from "cm/searchMatchNavigation";
import { afterEach, describe, expect, it } from "vitest";

const views: EditorView[] = [];

afterEach(() => {
	while (views.length) views.pop()?.destroy();
	document.body.replaceChildren();
});

describe("findSearchMatch", () => {
	it("clears stale selection matches when an escape-sequence query has no match", () => {
		const view = createSearchView(String.raw`aaaaaaaa  \r   \n   \n `);
		setQuery(view, "\\");
		expect(findSearchMatch(view, 1, false, true)).toBe(true);
		expect(selectedText(view)).toBe("\\");
		const collapseStaleSelection = selectionMatchesQuery(view);
		expect(collapseStaleSelection).toBe(true);

		setQuery(view, String.raw`\r`);
		expect(selectionMatchesQuery(view)).toBe(false);
		expect(findSearchMatch(view, 1, false, collapseStaleSelection)).toBe(false);

		expect(view.state.selection.main.empty).toBe(true);
		expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
		expect(view.dom.querySelectorAll(".cm-searchMatch")).toHaveLength(0);
	});

	it("leaves an unrelated selection unchanged when navigation fails", () => {
		const view = createSearchView("foo");
		view.dispatch({ selection: { anchor: 0, head: 3 } });
		setQuery(view, "missing");

		expect(findSearchMatch(view, 1, false, false)).toBe(false);

		expect(view.state.selection.main.empty).toBe(false);
		expect(selectedText(view)).toBe("foo");
	});

	it("preserves unrelated ranges when collapsing a stale main selection", () => {
		const view = createSearchView("foo bar");
		setQuery(view, "foo");
		view.dispatch({
			selection: EditorSelection.create(
				[EditorSelection.range(0, 3), EditorSelection.cursor(4)],
				0,
			),
		});
		const collapseStaleSelection = selectionMatchesQuery(view);
		expect(collapseStaleSelection).toBe(true);

		setQuery(view, "missing");
		expect(findSearchMatch(view, 1, false, collapseStaleSelection)).toBe(false);

		const selection = view.state.selection;
		expect(selection.ranges).toHaveLength(2);
		expect(selection.main.empty).toBe(true);
		expect(selection.main.from).toBe(0);
		const unrelated = selection.ranges.find(
			(_, index) => index !== selection.mainIndex,
		);
		expect(unrelated?.from).toBe(4);
		expect(unrelated?.empty).toBe(true);
	});

	it("extends and replaces regex matches while typing a plain word", () => {
		const view = createSearchView("Boxes, Boses");

		expect(typeQuery(view, "B", true)).toBe(true);
		expect(selectedText(view)).toBe("B");
		expect(typeQuery(view, "Bo", true)).toBe(true);
		expect(selectedText(view)).toBe("Bo");
		expect(view.state.selection.main.from).toBe(0);
		expect(typeQuery(view, "Bos", true)).toBe(true);

		expect(view.state.selection.main.from).toBe(7);
		expect(selectedText(view)).toBe("Bos");
		expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
		expect(
			view.dom.querySelectorAll(".cm-searchMatch.cm-searchMatch-selected"),
		).toHaveLength(1);
	});

	it("recovers a stale regex selection already inside the overlapping match", () => {
		const view = createSearchView("Boxes, Boses");
		setQuery(view, "Bo", true);
		view.dispatch({ selection: { anchor: 7, head: 9 } });
		const collapseStaleSelection = selectionMatchesQuery(view);
		expect(collapseStaleSelection).toBe(true);

		setQuery(view, "Bos", true);
		expect(findSearchMatch(view, 1, false, collapseStaleSelection)).toBe(true);

		expect(view.state.selection.main.from).toBe(7);
		expect(selectedText(view)).toBe("Bos");
		expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
		expect(
			view.dom.querySelectorAll(".cm-searchMatch.cm-searchMatch-selected"),
		).toHaveLength(1);
	});

	it("keeps forward and backward navigation moving between matches", () => {
		const view = createSearchView("foo foo");
		setQuery(view, "foo");

		expect(findSearchMatch(view, 1, false, true)).toBe(true);
		expect(view.state.selection.main.from).toBe(0);
		expect(findSearchMatch(view, 1, false, true)).toBe(true);
		expect(view.state.selection.main.from).toBe(4);
		expect(findSearchMatch(view, 1, true, true)).toBe(true);
		expect(view.state.selection.main.from).toBe(0);
	});

	it("keeps the only current match selected when navigation wraps", () => {
		const view = createSearchView("foo");
		setQuery(view, "foo");
		expect(findSearchMatch(view, 1, false, true)).toBe(true);
		expect(selectedText(view)).toBe("foo");

		expect(findSearchMatch(view, 1, false, true)).toBe(true);

		expect(view.state.selection.main.empty).toBe(false);
		expect(selectedText(view)).toBe("foo");
	});

	it("selects the complete literal match for an escaped backslash query", () => {
		const view = createSearchView(String.raw`aaaaaaaa  \r   \n   \n `);
		setQuery(view, "\\");
		expect(findSearchMatch(view, 1, false, true)).toBe(true);

		setQuery(view, String.raw`\\r`);
		expect(findSearchMatch(view, 1, false, true)).toBe(true);

		expect(selectedText(view)).toBe(String.raw`\r`);
		expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
		expect(
			view.dom.querySelectorAll(".cm-searchMatch.cm-searchMatch-selected"),
		).toHaveLength(1);
	});
});

function createSearchView(doc: string): EditorView {
	const view = new EditorView({
		state: EditorState.create({
			doc,
			extensions: [
				EditorState.allowMultipleSelections.of(true),
				search(),
				searchMatchHighlighter,
				highlightSelectionMatches(),
			],
		}),
		parent: document.body,
	});
	views.push(view);
	return view;
}

function typeQuery(
	view: EditorView,
	searchText: string,
	regexp = false,
): boolean {
	const collapseStaleSelection = selectionMatchesQuery(view);
	setQuery(view, searchText, regexp);
	return findSearchMatch(view, 1, false, collapseStaleSelection);
}

function setQuery(view: EditorView, searchText: string, regexp = false): void {
	view.dispatch({
		effects: setSearchQuery.of(new SearchQuery({ search: searchText, regexp })),
	});
}

function selectedText(view: EditorView): string {
	const { from, to } = view.state.selection.main;
	return view.state.sliceDoc(from, to);
}
