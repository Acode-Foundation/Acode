import {
	findNext as cmFindNext,
	findPrevious as cmFindPrevious,
	getSearchQuery,
	type SearchQuery,
} from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export default function findSearchMatch(
	editor: EditorView,
	steps: number,
	backward: boolean,
	collapseOnFailure: boolean,
): boolean {
	const runCommand = backward ? cmFindPrevious : cmFindNext;
	let found = false;

	for (let step = 0; step < steps; step++) {
		if (!runCommand(editor)) break;
		found = true;
	}

	if (!found && collapseOnFailure && !selectionMatchesQuery(editor)) {
		collapseSearchSelection(editor);
	}
	return found;
}

export function selectionMatchesQuery(
	editor: EditorView,
	query: SearchQuery | null = getSearchQuery(editor.state),
): boolean {
	try {
		if (!editor || !query?.valid || !query.search) return false;
		const range = editor.state.selection.main;
		if (range.from === range.to) return false;
		const cursor = query.getCursor(editor.state.doc, range.from, range.to);
		const result = cursor.next();
		return (
			!result.done &&
			result.value.from === range.from &&
			result.value.to === range.to
		);
	} catch (_) {
		return false;
	}
}

function collapseSearchSelection(editor: EditorView): void {
	const { selection } = editor.state;
	if (selection.ranges.length === 1 && selection.main.empty) return;
	editor.dispatch({ selection: EditorSelection.cursor(selection.main.head) });
}
