import "./style.scss";
import CaretDrag from "cm/cursorController/caretDrag";
import cursorFeedback from "cm/cursorController/feedback";
import keyboardHandler from "handlers/keyboard";
import { key, setQuicktoolsUsed } from "handlers/quickTools";
import appSettings from "lib/settings";
import CursorIndicator from "./indicator";
import CursorKnob from "./knob";

const HOLD_TO_SELECT_MS = 350;
const HOLD_SLOP_PX = 6;
const EDGE_FEEDBACK_MS = 170;
const GUARDED_EVENTS = ["touchstart", "click", "contextmenu"];
const PLACEMENT_EVENTS = ["switch-file", "file-loaded"];

/**
 * A pointing-stick knob on the Quick Tools seam. Once a touch starts on it,
 * the knob captures the pointer, so the finger keeps steering the caret
 * wherever it travels, including over the soft keyboard.
 */
export default class CursorController {
	#knob = new CursorKnob();
	#indicator = new CursorIndicator();
	#gesture = null;
	#frame = 0;

	mount($footer) {
		this.#knob.mount($footer);
		const $knob = this.#knob.element;
		$knob.addEventListener("pointerdown", this.#begin);
		for (const type of GUARDED_EVENTS) {
			$knob.addEventListener(type, stopEvent, { passive: false });
		}

		new MutationObserver(this.#place).observe($footer, { childList: true });
		editorManager.on(PLACEMENT_EVENTS, this.#onFileChange);
		appSettings.on("update:cursorController", this.#place);
		keyboardHandler.on("keyboardShow", this.#place);
		keyboardHandler.on("keyboardHide", this.#place);
		$footer.addEventListener("transitionend", this.#onFooterTransition);
		new ResizeObserver(this.#place).observe(root);
		document.addEventListener("focusin", this.#onFocusChange);
		document.addEventListener("focusout", this.#onFocusChange);
		key.on("shift", this.#place);
		this.#place();
	}

	#place = () => {
		cancelAnimationFrame(this.#frame);
		this.#frame = requestAnimationFrame(() => {
			this.#knob.place(this.#shouldShow());
		});
	};

	#onFooterTransition = (event) => {
		if (event.target === event.currentTarget) this.#place();
	};

	#onFocusChange = (event) => {
		if (getEditorView()?.dom.contains(event.target)) this.#place();
	};

	#onFileChange = () => {
		if (this.#gesture) this.#finish();
		this.#place();
	};

	#shouldShow() {
		if (this.#gesture) return true;
		if (!appSettings.value.cursorController) return false;
		const view = getEditorView();
		return !!view && (view.hasFocus || key.shift);
	}

	#begin = (event) => {
		stopEvent(event);
		if (this.#gesture) return;

		const view = getEditorView();
		if (!view) {
			cursorFeedback("edge");
			this.#knob.bump();
			return;
		}

		const $knob = this.#knob.element;
		$knob.setPointerCapture(event.pointerId);
		const gesture = {
			view,
			drag: new CaretDrag(view),
			touchSelection: getTouchSelectionController(),
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			offsetX: 0,
			offsetY: 0,
			dirty: false,
			selecting: key.shift,
			selectionMade: false,
			edgeLatched: false,
			edgeAt: 0,
			holdTimer: 0,
			frame: 0,
		};
		this.#gesture = gesture;
		if (gesture.selecting) {
			gesture.drag.extend = true;
		} else {
			gesture.holdTimer = setTimeout(this.#startSelection, HOLD_TO_SELECT_MS);
		}

		$knob.addEventListener("pointermove", this.#onMove);
		$knob.addEventListener("pointerup", this.#onEnd);
		$knob.addEventListener("pointercancel", this.#onEnd);
		$knob.addEventListener("lostpointercapture", this.#onEnd);
		this.#knob.setActive(true);
		this.#knob.setSelecting(gesture.selecting);
		gesture.touchSelection?.holdMenu(true);
		this.#indicator.show(view, gesture.selecting);
		cursorFeedback("start");
	};

	#onMove = (event) => {
		const gesture = this.#gesture;
		if (!gesture || event.pointerId !== gesture.pointerId) return;
		gesture.offsetX = event.clientX - gesture.startX;
		gesture.offsetY = event.clientY - gesture.startY;
		gesture.dirty = true;
		this.#knob.lean(event.clientX, event.clientY);
		if (
			gesture.holdTimer &&
			Math.hypot(gesture.offsetX, gesture.offsetY) > HOLD_SLOP_PX
		) {
			clearTimeout(gesture.holdTimer);
			gesture.holdTimer = 0;
		}
		this.#requestStep(gesture);
	};

	#requestStep(gesture) {
		if (!gesture.frame) gesture.frame = requestAnimationFrame(this.#tick);
	}

	#tick = () => {
		const gesture = this.#gesture;
		if (!gesture) return;
		gesture.frame = 0;
		if (!gesture.dirty || gesture.holdTimer) return;
		gesture.dirty = false;
		this.#step(gesture);
	};

	#step(gesture) {
		const { view } = gesture;
		setQuicktoolsUsed();
		const { moved, blocked, changedRow } = gesture.drag.update(
			gesture.offsetX,
			gesture.offsetY,
		);

		if (changedRow) gesture.edgeLatched = false;
		const hitEdge = blocked && !gesture.edgeLatched;
		if (hitEdge) {
			gesture.edgeLatched = true;
			gesture.edgeAt = performance.now();
			cursorFeedback("edge");
			this.#knob.bump();
		}
		if (!moved) return;

		if (gesture.selecting) gesture.selectionMade = true;
		if (performance.now() - gesture.edgeAt > EDGE_FEEDBACK_MS) {
			cursorFeedback("tick");
		}
		this.#indicator.show(view, gesture.selecting);
	}

	#startSelection = () => {
		const gesture = this.#gesture;
		if (!gesture) return;
		gesture.holdTimer = 0;
		gesture.selecting = true;
		gesture.drag.extend = true;
		cursorFeedback("select");
		this.#knob.setSelecting(true);
		this.#indicator.show(gesture.view, true);
		this.#requestStep(gesture);
	};

	#onEnd = (event) => {
		const gesture = this.#gesture;
		if (event.pointerId !== gesture?.pointerId) return;
		if (event.type === "pointerup" && gesture.dirty && !gesture.holdTimer) {
			gesture.dirty = false;
			this.#step(gesture);
		}
		this.#finish();
	};

	#finish() {
		const gesture = this.#gesture;
		this.#gesture = null;

		const { view, pointerId } = gesture;
		const $knob = this.#knob.element;
		cancelAnimationFrame(gesture.frame);
		clearTimeout(gesture.holdTimer);
		$knob.removeEventListener("pointermove", this.#onMove);
		$knob.removeEventListener("pointerup", this.#onEnd);
		$knob.removeEventListener("pointercancel", this.#onEnd);
		$knob.removeEventListener("lostpointercapture", this.#onEnd);
		if ($knob.hasPointerCapture(pointerId))
			$knob.releasePointerCapture(pointerId);

		this.#knob.setActive(false);
		this.#indicator.hide();

		const selected = !view.state.selection.main.empty;
		cursorFeedback(gesture.selectionMade && selected ? "confirm" : "end");
		gesture.touchSelection?.holdMenu(false);
		this.#place();
	}
}

function stopEvent(event) {
	event.preventDefault();
	event.stopPropagation();
}

function getEditorView() {
	const { editor, activeFile } = editorManager;
	return activeFile?.type === "editor" ? editor : null;
}

function getTouchSelectionController() {
	return editorManager.activePane?.touchSelectionController;
}
