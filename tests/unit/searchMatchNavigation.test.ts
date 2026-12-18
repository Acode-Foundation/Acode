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
		const previousQuery = setQuery(view, "\\");
		expect(findSearchMatch(view, 1, false, null)).toBe(true);
		expect(selectedText(view)).toBe("\\");

		setQuery(view, String.raw`\r`);
		expect(selectionMatchesQuery(view)).toBe(false);
		expect(findSearchMatch(view, 1, false, previousQuery)).toBe(false);

		expect(view.state.selection.main.empty).toBe(true);
		expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
		expect(view.dom.querySelectorAll(".cm-searchMatch")).toHaveLength(0);
	});

	it("leaves an unrelated selection unchanged when navigation fails", () => {
		const view = createSearchView("foo");
		view.dispatch({ selection: { anchor: 0, head: 3 } });
		const previousQuery = setQuery(view, "bar");
		setQuery(view, "missing");

		expect(findSearchMatch(view, 1, false, previousQuery)).toBe(false);

		expect(view.state.selection.main.empty).toBe(false);
		expect(selectedText(view)).toBe("foo");
	});

	it("preserves unrelated ranges when collapsing a stale main selection", () => {
		const view = createSearchView("foo bar");
		const previousQuery = setQuery(view, "foo");
		view.dispatch({
			selection: EditorSelection.create(
				[EditorSelection.range(0, 3), EditorSelection.cursor(4)],
				0,
			),
		});

		setQuery(view, "missing");
		expect(findSearchMatch(view, 1, false, previousQuery)).toBe(false);

		const selection = view.state.selection;
		expect(selection.ranges).toHaveLength(2);
		expect(selection.main.empty).toBe(true);
		expect(selection.main.from).toBe(0);
		const unrelated = selection.ranges.find(
			(range) => range !== selection.main,
		);
		expect(unrelated?.from).toBe(4);
		expect(unrelated?.empty).toBe(true);
	});

	it("extends and replaces regex matches while typing a plain word", () => {
		const view = createSearchView("Boxes, Boses");
		const typing = createTyping(view, true);

		typing.type("B");
		expect(selectedText(view)).toBe("B");
		typing.type("Bo");
		expect(selectedText(view)).toBe("Bo");
		expect(view.state.selection.main.from).toBe(0);
		typing.type("Bos");

		expect(view.state.selection.main.from).toBe(7);
		expect(selectedText(view)).toBe("Bos");
		expectOnlyCurrentMatch(view);
	});

	it("recovers a stale regex selection already inside the overlapping match", () => {
		const view = createSearchView("Boxes, Boses");
		const previousQuery = setQuery(view, "Bo", true);
		view.dispatch({ selection: { anchor: 7, head: 9 } });

		setQuery(view, "Bos", true);
		expect(findSearchMatch(view, 1, false, previousQuery)).toBe(true);

		expect(view.state.selection.main.from).toBe(7);
		expect(selectedText(view)).toBe("Bos");
		expectOnlyCurrentMatch(view);
	});

	it("keeps the current match while a regex passes through an invalid pattern", () => {
		const view = createSearchView("x.y x");
		const typing = createTyping(view, true);

		typing.type("x");
		expect(selectedText(view)).toBe("x");
		typing.type("x\\");
		typing.type("x\\.");

		expect(view.state.selection.main.from).toBe(0);
		expect(selectedText(view)).toBe("x.");
		expectOnlyCurrentMatch(view);
	});

	it("does not skip the match under the cursor after an invalid regex step", () => {
		const view = createSearchView("a1 a2");
		const typing = createTyping(view, true);

		typing.type("a");
		typing.type("a\\");
		typing.type("a\\d");

		expect(view.state.selection.main.from).toBe(0);
		expect(selectedText(view)).toBe("a1");
	});

	it("keeps forward and backward navigation moving between matches", () => {
		const view = createSearchView("foo foo");
		const query = setQuery(view, "foo");

		expect(findSearchMatch(view, 1, false, query)).toBe(true);
		expect(view.state.selection.main.from).toBe(0);
		expect(findSearchMatch(view, 1, false, query)).toBe(true);
		expect(view.state.selection.main.from).toBe(4);
		expect(findSearchMatch(view, 1, true, query)).toBe(true);
		expect(view.state.selection.main.from).toBe(0);
	});

	it("keeps the only current match selected when navigation wraps", () => {
		const view = createSearchView("foo");
		const query = setQuery(view, "foo");
		expect(findSearchMatch(view, 1, false, query)).toBe(true);
		expect(selectedText(view)).toBe("foo");

		expect(findSearchMatch(view, 1, false, query)).toBe(true);

		expect(view.state.selection.main.empty).toBe(false);
		expect(selectedText(view)).toBe("foo");
	});

	it("selects the complete literal match for an escaped backslash query", () => {
		const view = createSearchView(String.raw`aaaaaaaa  \r   \n   \n `);
		const typing = createTyping(view, false);

		typing.type("\\");
		typing.type("\\\\");
		typing.type(String.raw`\\r`);

		expect(selectedText(view)).toBe(String.raw`\r`);
		expectOnlyCurrentMatch(view);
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

/**
 * Mirrors how the quick tools search input runs `find(0, false)` on every
 * keystroke, including skipping invalid regex patterns.
 */
function createTyping(view: EditorView, regexp: boolean) {
	let lastValidQuery: SearchQuery | null = null;
	return {
		type(searchText: string): void {
			const query = setQuery(view, searchText, regexp);
			if (!query.valid) return;
			const previousQuery = lastValidQuery;
			lastValidQuery = query;
			if (selectionMatchesQuery(view, query)) return;
			findSearchMatch(view, 1, false, previousQuery);
		},
	};
}

function setQuery(
	view: EditorView,
	searchText: string,
	regexp = false,
): SearchQuery {
	const query = new SearchQuery({ search: searchText, regexp });
	view.dispatch({ effects: setSearchQuery.of(query) });
	return query;
}

function selectedText(view: EditorView): string {
	const { from, to } = view.state.selection.main;
	return view.state.sliceDoc(from, to);
}

function expectOnlyCurrentMatch(view: EditorView): void {
	expect(view.dom.querySelectorAll(".cm-selectionMatch")).toHaveLength(0);
	expect(
		view.dom.querySelectorAll(".cm-searchMatch.cm-searchMatch-selected"),
	).toHaveLength(1);
}
