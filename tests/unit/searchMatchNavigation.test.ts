// @vitest-environment happy-dom

import {
	highlightSelectionMatches,
	SearchQuery,
	search,
	setSearchQuery,
} from "@codemirror/search";
import { EditorState } from "@codemirror/state";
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
		const collapseOnFailure = selectionMatchesQuery(view);
		expect(collapseOnFailure).toBe(true);

		setQuery(view, String.raw`\r`);
		expect(selectionMatchesQuery(view)).toBe(false);
		expect(findSearchMatch(view, 1, false, collapseOnFailure)).toBe(false);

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

function setQuery(view: EditorView, searchText: string): void {
	view.dispatch({
		effects: setSearchQuery.of(new SearchQuery({ search: searchText })),
	});
}

function selectedText(view: EditorView): string {
	const { from, to } = view.state.selection.main;
	return view.state.sliceDoc(from, to);
}
