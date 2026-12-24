import {
	EditorSelection,
	type EditorState,
	type SelectionRange,
	type TransactionSpec,
} from "@codemirror/state";

interface Coords {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

export interface CaretDragView {
	state: EditorState;
	scrollDOM: { scrollLeft: number };
	defaultLineHeight: number;
	dispatch(spec: TransactionSpec): void;
	moveVertically(start: SelectionRange, forward: boolean): SelectionRange;
	coordsAtPos(pos: number, side?: -1 | 1): Coords | null;
	posAtCoords(coords: { x: number; y: number }, precise: false): number | null;
}

export interface CaretDragResult {
	moved: boolean;
	blocked: boolean;
	changedRow: boolean;
}

/**
 * The caret follows the finger 1:1, with no speed curve. A position at a
 * soft-wrap break belongs to two visual rows, so ranges keep their `assoc`
 * to stay on the row the finger is on.
 */
export default class CaretDrag {
	#view: CaretDragView;
	#anchor: number | null = null;
	#startX: number | null = null;
	#startScrollLeft = 0;
	#originY = 0;
	#lineOffset = 0;

	constructor(view: CaretDragView) {
		this.#view = view;
		this.#captureStart(0);
	}

	set extend(value: boolean) {
		this.#anchor = value ? this.#view.state.selection.main.anchor : null;
	}

	update(offsetX: number, offsetY: number): CaretDragResult {
		const view = this.#view;
		if (this.#startX == null) this.#captureStart(offsetX);
		const { main } = view.state.selection;
		const lineHeight = view.defaultLineHeight || 1;
		const targetLines = Math.round((offsetY - this.#originY) / lineHeight);
		let range = EditorSelection.cursor(main.head, main.assoc);
		let blocked = false;
		let changedRow = false;

		while (this.#lineOffset !== targetLines) {
			const forward = targetLines > this.#lineOffset;
			const next = view.moveVertically(range, forward);
			if (this.#sameRow(range, next)) {
				blocked = true;
				this.#originY = offsetY - this.#lineOffset * lineHeight;
				break;
			}
			range = next;
			changedRow = true;
			this.#lineOffset += forward ? 1 : -1;
		}

		const target = this.#cursorAtX(range, offsetX) ?? range;
		const { head, assoc } = target;
		const anchor = Math.min(this.#anchor ?? head, view.state.doc.length);
		const sameSide = anchor !== head || assoc < 0 === main.assoc < 0;
		if (anchor === main.anchor && head === main.head && sameSide) {
			return { moved: false, blocked, changedRow };
		}
		view.dispatch({
			selection: EditorSelection.create([
				EditorSelection.range(anchor, head, undefined, undefined, assoc),
			]),
			scrollIntoView: true,
			userEvent: "select",
		});
		return { moved: true, blocked, changedRow };
	}

	#captureStart(offsetX: number): void {
		const view = this.#view;
		const { main } = view.state.selection;
		const coords = this.#coords(main.head, main.assoc);
		if (!coords) return;
		this.#startX = coords.left - offsetX;
		this.#startScrollLeft = view.scrollDOM.scrollLeft;
	}

	#sameRow(from: SelectionRange, to: SelectionRange): boolean {
		if (from.head === to.head && from.assoc < 0 === to.assoc < 0) return true;
		const before = this.#coords(from.head, from.assoc);
		const after = this.#coords(to.head, to.assoc);
		if (!before || !after) {
			const { doc } = this.#view.state;
			return doc.lineAt(from.head).number === doc.lineAt(to.head).number;
		}
		return this.#sameTop(before, after);
	}

	#cursorAtX(range: SelectionRange, offsetX: number): SelectionRange | null {
		const view = this.#view;
		const row = this.#coords(range.head, range.assoc);
		if (!row || this.#startX == null) return null;
		const scrolled = view.scrollDOM.scrollLeft - this.#startScrollLeft;
		const pos = view.posAtCoords(
			{
				x: this.#startX + offsetX - scrolled,
				y: (row.top + row.bottom) / 2,
			},
			false,
		);
		if (pos == null) return null;
		const after = view.coordsAtPos(pos, 1);
		const endOfRow = !!after && !this.#sameTop(after, row);
		return EditorSelection.cursor(pos, endOfRow ? -1 : 0);
	}

	#coords(pos: number, assoc: number): Coords | null {
		return this.#view.coordsAtPos(pos, assoc < 0 ? -1 : 1);
	}

	#sameTop(a: Coords, b: Coords): boolean {
		return Math.abs(a.top - b.top) < (this.#view.defaultLineHeight || 1) / 2;
	}
}
