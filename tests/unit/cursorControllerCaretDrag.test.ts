import {
	EditorSelection,
	EditorState,
	type SelectionRange,
	type TransactionSpec,
} from "@codemirror/state";
import CaretDrag from "cm/cursorController/caretDrag";
import { describe, expect, it } from "vitest";

const CHAR_WIDTH = 8;
const LINE_HEIGHT = 20;

describe("CaretDrag", () => {
	it("puts the caret under the finger's horizontal offset", () => {
		const view = createView("abcdef", 1);
		const drag = new CaretDrag(view);
		drag.update(CHAR_WIDTH * 2, 0);
		expect(head(view)).toBe(3);
		drag.update(-CHAR_WIDTH, 0);
		expect(head(view)).toBe(0);
	});

	it("moves one line per line height of travel, with no speed-up", () => {
		const view = createView("abc\ndef\nghi", 1);
		const drag = new CaretDrag(view);
		drag.update(0, LINE_HEIGHT * 0.4);
		expect(head(view)).toBe(1);
		drag.update(0, LINE_HEIGHT);
		expect(head(view)).toBe(5);
		drag.update(0, LINE_HEIGHT * 2);
		expect(head(view)).toBe(9);
	});

	it("keeps the finger's column across short lines", () => {
		const view = createView("abcdef\nab\nabcdef", 5);
		const drag = new CaretDrag(view);
		drag.update(0, LINE_HEIGHT);
		expect(head(view)).toBe(9);
		drag.update(0, LINE_HEIGHT * 2);
		expect(head(view)).toBe(15);
	});

	it("extends from a fixed anchor while selecting", () => {
		const view = createView("abcdef", 1);
		const drag = new CaretDrag(view);
		drag.extend = true;
		drag.update(CHAR_WIDTH * 3, 0);
		const { anchor, head: selectionHead } = view.state.selection.main;
		expect([anchor, selectionHead]).toEqual([1, 4]);
	});

	it("reports the document edge and responds at once on the way back", () => {
		const view = createView("abc\ndef", 1);
		const drag = new CaretDrag(view);
		expect(drag.update(0, -LINE_HEIGHT * 3).blocked).toBe(true);
		expect(head(view)).toBe(1);

		drag.update(0, -LINE_HEIGHT * 2);
		expect(head(view)).toBe(5);
	});

	it("reports a row change only when the caret changes rows", () => {
		const view = createView("abc\ndef", 1);
		const drag = new CaretDrag(view);
		expect(drag.update(0, -LINE_HEIGHT).changedRow).toBe(false);
		expect(drag.update(8, -LINE_HEIGHT).changedRow).toBe(false);
		expect(drag.update(8, 0).changedRow).toBe(true);
	});

	it("moves between soft-wrapped rows without a false edge", () => {
		const view = createWrappedView("abcd efghijkl mnopqrst", [5, 14], 13);
		const drag = new CaretDrag(view);
		expect(drag.update(0, -LINE_HEIGHT).blocked).toBe(false);
		expect(head(view)).toBe(5);
		expect(view.state.selection.main.assoc).toBe(-1);

		drag.update(0, 0);
		expect(head(view)).toBe(13);
	});

	it("keeps a selection anchor inside a shrunken document", () => {
		const view = createView("abc\ndef", 6);
		const drag = new CaretDrag(view);
		drag.extend = true;
		view.state = EditorState.create({
			doc: "ab",
			selection: EditorSelection.cursor(1),
		});
		expect(() => drag.update(CHAR_WIDTH, 0)).not.toThrow();
		expect(view.state.selection.main.anchor).toBeLessThanOrEqual(2);
	});
});

function head(view: ReturnType<typeof createView>) {
	return view.state.selection.main.head;
}

function createView(doc: string, cursor: number) {
	const view = {
		state: EditorState.create({
			doc,
			selection: EditorSelection.cursor(cursor),
		}),
		scrollDOM: { scrollLeft: 0 },
		defaultLineHeight: LINE_HEIGHT,
		dispatch(spec: TransactionSpec) {
			view.state = view.state.update(spec).state;
		},
		coordsAtPos(pos: number) {
			const line = view.state.doc.lineAt(pos);
			const left = (pos - line.from) * CHAR_WIDTH;
			const top = (line.number - 1) * LINE_HEIGHT;
			return { left, right: left, top, bottom: top + LINE_HEIGHT };
		},
		posAtCoords({ x, y }: { x: number; y: number }) {
			const { doc: text } = view.state;
			const number = Math.min(
				text.lines,
				Math.max(1, Math.floor(y / LINE_HEIGHT) + 1),
			);
			const line = text.line(number);
			const column = Math.min(
				line.length,
				Math.max(0, Math.round(x / CHAR_WIDTH)),
			);
			return line.from + column;
		},
		moveVertically(start: SelectionRange, forward: boolean) {
			const { doc: text } = view.state;
			const line = text.lineAt(start.head);
			const number = line.number + (forward ? 1 : -1);
			if (number < 1) return EditorSelection.cursor(0);
			if (number > text.lines) return EditorSelection.cursor(text.length);
			const target = text.line(number);
			return EditorSelection.cursor(
				Math.min(target.to, target.from + start.head - line.from),
			);
		},
	};
	return view;
}

function createWrappedView(text: string, breaks: number[], cursor: number) {
	const starts = [0, ...breaks];
	const ends = [...breaks, text.length];
	const last = starts.length - 1;
	const rowOf = (pos: number, side: number) => {
		for (let row = 0; row <= last; row++) {
			const atEnd = pos === ends[row] && (side < 0 || row === last);
			const inside = pos >= starts[row] && pos < ends[row];
			if (atEnd || (inside && !(pos === starts[row] && side < 0 && row > 0)))
				return row;
		}
		return last;
	};
	const cursorInRow = (row: number, column: number) => {
		const pos = starts[row] + Math.min(column, ends[row] - starts[row]);
		return EditorSelection.cursor(
			pos,
			pos === ends[row] && row < last ? -1 : 0,
		);
	};
	const view = {
		state: EditorState.create({
			doc: text,
			selection: EditorSelection.cursor(cursor),
		}),
		scrollDOM: { scrollLeft: 0 },
		defaultLineHeight: LINE_HEIGHT,
		dispatch(spec: TransactionSpec) {
			view.state = view.state.update(spec).state;
		},
		coordsAtPos(pos: number, side = 1) {
			const row = rowOf(pos, side);
			const left = (pos - starts[row]) * CHAR_WIDTH;
			const top = row * LINE_HEIGHT;
			return { left, right: left, top, bottom: top + LINE_HEIGHT };
		},
		posAtCoords({ x, y }: { x: number; y: number }) {
			const row = Math.min(last, Math.max(0, Math.floor(y / LINE_HEIGHT)));
			return cursorInRow(row, Math.max(0, Math.round(x / CHAR_WIDTH))).head;
		},
		moveVertically(start: SelectionRange, forward: boolean) {
			const row = rowOf(start.head, start.assoc < 0 ? -1 : 1);
			const next = row + (forward ? 1 : -1);
			if (next < 0) return EditorSelection.cursor(0);
			if (next > last) return EditorSelection.cursor(text.length);
			return cursorInRow(next, start.head - starts[row]);
		},
	};
	return view;
}
