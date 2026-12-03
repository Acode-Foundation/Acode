import quickTools from "components/quickTools";

const MAX_LEAN_PX = 3;
const LEAN_REACH_PX = 20;
const KNOB_RADIUS_PX = 10;
const BUMP_MS = 220;

/**
 * The cursor knob dot, centered on the seam between the Quick Tools
 * rows. It floats over the rows, so the Quick Tools layout is untouched.
 */
export default class CursorKnob {
	#element = <span className="cursor-knob hidden" aria-hidden="true"></span>;
	#footer = null;
	#center = null;
	#bumpTimer = 0;

	get element() {
		return this.#element;
	}

	mount($footer) {
		this.#footer = $footer;
		root.appendOuter(this.#element);
	}

	place(visible) {
		this.#apply(visible ? this.#measure() : null);
	}

	lean(clientX, clientY) {
		if (!this.#center) return;
		const dx = reach(clientX - this.#center.x);
		const dy = reach(clientY - this.#center.y);
		const { style } = this.#element;
		style.setProperty("--lean-x", `${dx * MAX_LEAN_PX}px`);
		style.setProperty("--lean-y", `${dy * MAX_LEAN_PX}px`);
	}

	setActive(active) {
		this.#element.classList.toggle("active", active);
		if (active) {
			const rect = this.#element.getBoundingClientRect();
			this.#center = {
				x: rect.left + rect.width / 2,
				y: rect.top + rect.height / 2,
			};
			return;
		}
		this.#center = null;
		this.#element.style.removeProperty("--lean-x");
		this.#element.style.removeProperty("--lean-y");
		this.setSelecting(false);
	}

	setSelecting(selecting) {
		this.#element.dataset.selecting = String(selecting);
	}

	bump() {
		const $knob = this.#element;
		$knob.classList.remove("bump");
		void $knob.offsetWidth;
		$knob.classList.add("bump");
		clearTimeout(this.#bumpTimer);
		this.#bumpTimer = setTimeout(() => $knob.classList.remove("bump"), BUMP_MS);
	}

	#measure() {
		const $footer = this.#footer;
		const rows = [quickTools.$row1, quickTools.$row2].filter(($row) =>
			$footer.contains($row),
		);
		if (!rows.length) return null;

		const rootRect = root.getBoundingClientRect();
		const footerRect = $footer.getBoundingClientRect();
		const firstRect = rows[0].getBoundingClientRect();
		const y =
			rows.length > 1 ? firstRect.bottom : firstRect.top + KNOB_RADIUS_PX;
		return {
			x: footerRect.left + footerRect.width / 2 - rootRect.left,
			bottom: rootRect.bottom - y,
			rows: rows.length,
		};
	}

	#apply(layout) {
		this.#element.classList.toggle("hidden", !layout);
		if (!layout) return;
		const { style, dataset } = this.#element;
		style.left = `${layout.x}px`;
		style.bottom = `${layout.bottom}px`;
		dataset.rows = String(layout.rows);
	}
}

function reach(offset) {
	return Math.max(-1, Math.min(1, offset / LEAN_REACH_PX));
}
