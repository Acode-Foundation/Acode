const BADGE_GAP = 10;
const BADGE_EDGE = 8;
const HIDE_DELAY_MS = 150;

/**
 * A caret and a `line:column` label drawn over the editor while the cursor
 * knob is held. The canvas editor hides its own caret while the soft
 * keyboard is closed, so the knob draws one to stay visible either way.
 */
export default class CursorIndicator {
	#element = <div className="cursor-controller-badge" aria-hidden="true"></div>;
	#caret = <span className="cursor-controller-caret"></span>;
	#hideTimer = 0;
	#active = false;

	show(view, selecting) {
		clearTimeout(this.#hideTimer);
		this.#active = true;
		if (!this.#element.isConnected) {
			document.body.append(this.#caret, this.#element);
		}
		const { state } = view;
		const { main } = state.selection;
		const line = state.doc.lineAt(main.head);
		const column = main.head - line.from + 1;
		const selected = main.to - main.from;
		this.#element.textContent = selected
			? `${line.number}:${column} · ${selected}`
			: `${line.number}:${column}`;
		this.#element.dataset.selecting = String(selecting);
		view.requestMeasure({
			key: "cursor-controller-badge",
			read: () => ({
				coords: view.coordsAtPos(main.head, main.assoc < 0 ? -1 : 1),
				width: this.#element.offsetWidth,
				height: this.#element.offsetHeight,
			}),
			write: (measured) => this.#place(measured),
		});
	}

	hide() {
		this.#active = false;
		this.#setVisible(false);
		clearTimeout(this.#hideTimer);
		this.#hideTimer = setTimeout(() => {
			this.#element.remove();
			this.#caret.remove();
		}, HIDE_DELAY_MS);
	}

	#place({ coords, width, height }) {
		if (!this.#active) return;
		if (!coords) {
			this.#setVisible(false);
			return;
		}
		const centerX = (coords.left + coords.right) / 2;
		const left = Math.min(
			Math.max(centerX - width / 2, BADGE_EDGE),
			innerWidth - width - BADGE_EDGE,
		);
		const above = coords.top - BADGE_GAP - height;
		const top = above >= BADGE_EDGE ? above : coords.bottom + BADGE_GAP;
		this.#element.style.transform = `translate(${left}px, ${top}px)`;
		this.#caret.style.height = `${coords.bottom - coords.top}px`;
		this.#caret.style.transform = `translate(${coords.left}px, ${coords.top}px)`;
		this.#setVisible(true);
	}

	#setVisible(visible) {
		this.#element.classList.toggle("visible", visible);
		this.#caret.classList.toggle("visible", visible);
	}
}
