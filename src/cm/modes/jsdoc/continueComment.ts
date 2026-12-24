import { syntaxTree } from "@codemirror/language";
import {
	type ChangeSpec,
	EditorSelection,
	type EditorState,
	Prec,
} from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { isJSDocOpener } from ".";

const SWALLOWED_OPENER = /^[ \t]*(?:[^ \t*\r\n].*)?\/\*/m;

interface BlockComment {
	from: number;
	to: number;
	closed: boolean;
}

/**
 * Enter inside a `/** ... *\/` comment starts the new line with ` * `, like
 * VS Code. Runs above the default keymap but below the completion keymap, so
 * Enter still accepts an open completion.
 */
export const continueCommentKeymap = Prec.high(
	keymap.of([{ key: "Enter", run: insertNewlineContinueComment }]),
);

/**
 * Breaks the line inside a block comment and continues its `*` prefix.
 * Opening a JSDoc comment with Enter also closes it when it isn't closed yet.
 * Returns false (so the default newline runs) unless every cursor is inside
 * a comment line it can continue.
 */
export function insertNewlineContinueComment({
	state,
	dispatch,
}: Parameters<Command>[0]): boolean {
	if (state.readOnly) return false;
	let handled = true;
	const spec = state.changeByRange((range) => {
		const edit = range.empty ? commentLineBreak(state, range.head) : null;
		if (edit) return edit;
		handled = false;
		return { range };
	});
	if (!handled) return false;
	dispatch(state.update(spec, { scrollIntoView: true, userEvent: "input" }));
	return true;
}

function commentLineBreak(state: EditorState, pos: number) {
	const line = state.doc.lineAt(pos);
	const before = line.text.slice(0, pos - line.from);
	if (!before.includes("*")) return null;

	const comment = enclosingComment(state, pos);
	if (!comment) return null;

	const opensOnLine = comment.from >= line.from;
	let indent: string;
	if (opensOnLine) {
		const head = state.sliceDoc(comment.from, comment.from + 4);
		if (pos < comment.from + 3 || !isJSDocOpener(head)) return null;
		indent = `${leadingWhitespace(line.text)} `;
	} else {
		const star = /^([ \t]*)\*/.exec(before);
		if (!star) return null;
		indent = star[1];
	}

	let from = pos;
	while (from > line.from && isBlank(line.text[from - line.from - 1])) from--;
	const after = line.text.slice(pos - line.from);
	const rest = after.trimStart();
	const to = pos + after.length - rest.length;
	const insert = `${state.lineBreak}${indent}* `;
	const range = EditorSelection.cursor(from + insert.length);

	if (rest.startsWith("*/")) {
		return {
			changes: { from, to, insert: `${insert}${state.lineBreak}${indent}` },
			range,
		};
	}
	if (!opensOnLine || !needsCloser(state, comment, line.to)) {
		return { changes: { from, to, insert }, range };
	}
	const closer = `${state.lineBreak}${indent}*/`;
	const changes: ChangeSpec =
		to === line.to
			? { from, to, insert: insert + closer }
			: [
					{ from, to, insert },
					{ from: line.to, insert: closer },
				];
	return { changes, range };
}

function enclosingComment(
	state: EditorState,
	pos: number,
): BlockComment | null {
	let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
	for (; node; node = node.parent) {
		if (node.name !== "BlockComment") continue;
		const closed =
			node.to - node.from >= 4 && state.sliceDoc(node.to - 2, node.to) === "*/";
		if (pos < node.from + 2 || (closed && pos > node.to - 2)) return null;
		return { from: node.from, to: node.to, closed };
	}
	return null;
}

/**
 * An unclosed `/**` runs to the end of the file or to the next comment's
 * `*\/`, swallowing that comment's opener. A `/*` on a later line that
 * starts with `*` is comment text, so it doesn't count.
 */
function needsCloser(
	state: EditorState,
	comment: BlockComment,
	lineEnd: number,
): boolean {
	if (!comment.closed) return true;
	if (comment.to <= lineEnd) return false;
	return SWALLOWED_OPENER.test(state.sliceDoc(lineEnd, comment.to));
}

function leadingWhitespace(text: string): string {
	return /^[ \t]*/.exec(text)?.[0] ?? "";
}

function isBlank(char: string): boolean {
	return char === " " || char === "\t";
}
