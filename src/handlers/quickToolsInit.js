import { redoDepth, undoDepth } from "@codemirror/commands";
import { focusEditorIfEditable } from "cm/editorReadOnly";
import CursorController from "components/cursorController";
import quickTools from "components/quickTools";
import { description } from "components/quickTools/items";
import { hideTooltip, showTooltip } from "components/tooltip";
import config from "lib/config";
import { syncQuickToolsVisibility } from "lib/editorFile";
import quickToolsAdapters from "lib/quickToolsAdapter";
import { watchQuickToolsOverlays } from "lib/quickToolsOverlays";
import appSettings from "lib/settings";
import haptic from "utils/haptic";
import guardScrollInput from "./editorWorkaround";
import actions, { cancelQuickToolsModifierInput, key } from "./quickTools";

const CONTEXT_MENU_TIMEOUT = 500;
const MOVE_X_THRESHOLD = 50;
const TOUCH_EVENT_OPTIONS = { passive: false };

let time;
let moveX;
let movedX; // total moved x
let touchMoved;
let isClickMode;
let contextmenu;
let startTime;
let contextmenuTimeout;
let active = false; // is button already active
let slide = 0;
let longPress = false;

/**@type {HTMLElement} */
let $row;
/**@type {number} */
let timeout;
/**@type {HTMLElement} */
let $touchstart;

function reset() {
	clearTouchFeedback();
	moveX = 0;
	movedX = 0;
	time = 300;
	$row = null;
	$touchstart = null;
	contextmenu = false;
	touchMoved = undefined;
	contextmenuTimeout = null;
	active = false;
	longPress = false;
}

function clearTouchFeedback() {
	if ($touchstart && !active) {
		$touchstart.classList.remove("active");
	}
}

function discardAdapterCapture() {
	// Modifier sequences keep their selection until a key is dispatched.
	if (!key.shift && !key.ctrl && !key.alt && !key.meta)
		quickToolsAdapters.discardCapture();
}

/**
 * Initialize quick tools
 * @param {HTMLElement} $footer
 */
export default function init() {
	const { $footer, $toggler, $input } = quickTools;
	let adapterWasActive = false,
		visible;
	const refreshAdapter = () => {
		const hasAdapter = quickToolsAdapters.has();
		if (!hasAdapter && !adapterWasActive) {
			visible = undefined;
			return;
		}
		adapterWasActive = hasAdapter;
		const nextVisible = quickToolsAdapters.visible();
		if (visible !== nextVisible) {
			visible = nextVisible;
			syncQuickToolsVisibility(editorManager.activeFile);
		}
		updateHistoryButtons();
	};
	const clearAdapterInput = ({ preserveCapture = false } = {}) => {
		clearTimeout(timeout);
		touchcancel(undefined, { preserveCapture });
		reset();
		cancelQuickToolsModifierInput({ preserveCapture });
	};
	quickToolsAdapters.subscribe((change) => {
		if (change?.cancelled && change.tab === editorManager.activeFile)
			clearAdapterInput();
		refreshAdapter();
	});
	watchQuickToolsOverlays(quickToolsAdapters, clearAdapterInput);
	const capture = () => {
		discardAdapterCapture();
		quickToolsAdapters.capture();
	};
	$footer.addEventListener("pointerdown", capture, true);
	$footer.addEventListener("keydown", capture, true);
	$footer.addEventListener("pointercancel", discardAdapterCapture, true);
	$footer.addEventListener("scroll", discardAdapterCapture, true);
	const leaveQuickTools = (event) => {
		if (!quickToolsAdapters.has()) return;
		const path = event.composedPath();
		if (path.includes($footer) || path.includes($input)) return;
		quickToolsAdapters.discardCapture();
		if (key.shift || key.ctrl || key.alt || key.meta)
			cancelQuickToolsModifierInput();
	};
	document.addEventListener("pointerdown", leaveQuickTools, true);
	document.addEventListener("focusin", leaveQuickTools, true);

	$toggler.addEventListener("click", (e) => {
		e.preventDefault();
		e.stopPropagation();
		if (appSettings.value.vibrateOnTap) {
			haptic(config.VIBRATION_TIME);
		}
		actions("toggle");
	});

	key.on("shift", (value) => {
		if (value) $footer.setAttribute("data-shift", "true");
		else $footer.removeAttribute("data-shift");
	});

	key.on("ctrl", (value) => {
		if (value) $footer.setAttribute("data-ctrl", "true");
		else $footer.removeAttribute("data-ctrl");
	});

	key.on("alt", (value) => {
		if (value) $footer.setAttribute("data-alt", "true");
		else $footer.removeAttribute("data-alt");
	});

	key.on("meta", (value) => {
		if (value) $footer.setAttribute("data-meta", "true");
		else $footer.removeAttribute("data-meta");
	});

	editorManager.on(
		[
			"file-content-changed",
			"switch-file",
			"new-file",
			"file-loaded",
			"remove-file",
		],
		scheduleUpdateQuickToolsState,
	);

	editorManager.on("save-file", () => {
		scheduleUpdateQuickToolsState();
	});

	editorManager.on("editor-state-changed", updateHistoryButtons);
	editorManager.on("switch-file", () => {
		// activeFile already points to the incoming tab. Only sync cancels the
		// outgoing adapter; UI cleanup must preserve the incoming selection.
		if (adapterWasActive || quickToolsAdapters.has())
			clearAdapterInput({ preserveCapture: true });
		else cancelQuickToolsModifierInput();
		quickToolsAdapters.sync();
	});

	appSettings.on("update:quicktoolsItems:after", () => {
		setTimeout(updateHistoryButtons, 100);
	});

	root.append($footer);
	guardScrollInput($footer);
	new CursorController().mount($footer);
	if (appSettings.value.floatingButton) {
		root.appendOuter($toggler);
	}
	document.body.append($input);
	scheduleUpdateQuickToolsState();

	if (
		appSettings.value.quickToolsTriggerMode ===
		appSettings.QUICKTOOLS_TRIGGER_MODE_CLICK
	) {
		isClickMode = true;
		$footer.addEventListener("click", onclick);
		$footer.addEventListener("contextmenu", oncontextmenu, true);
		$footer.addEventListener("wheel", onwheel, { passive: false });
	} else {
		$footer.addEventListener("touchstart", touchstart, TOUCH_EVENT_OPTIONS);
		$footer.addEventListener("keydown", touchstart);
	}

	appSettings.on("update:quickToolsTriggerMode", (value) => {
		if (value === appSettings.QUICKTOOLS_TRIGGER_MODE_CLICK) {
			$footer.removeEventListener("touchstart", touchstart);
			$footer.removeEventListener("keydown", touchstart);
			$footer.addEventListener("contextmenu", onclick, true);
			$footer.addEventListener("click", onclick);
			$footer.addEventListener("wheel", onwheel, { passive: false });
		} else {
			$footer.removeEventListener("contextmenu", onclick, true);
			$footer.removeEventListener("click", onclick);
			$footer.removeEventListener("wheel", onwheel);
			$footer.addEventListener("keydown", touchstart);
			$footer.addEventListener("touchstart", touchstart, TOUCH_EVENT_OPTIONS);
		}
	});
}

function onwheel(e) {
	e.preventDefault();
	discardAdapterCapture();
	const $el = e.target;
	const { $row1, $row2 } = quickTools;
	let $row;

	if ($row1?.contains($el)) {
		$row = $row1;
	} else if ($row2?.contains($el)) {
		$row = $row2;
	}

	if ($row) {
		$row.scrollLeft += e.deltaY;
	}
}

function onclick(e) {
	reset();

	if (e.target.disabled) {
		discardAdapterCapture();
		e.preventDefault();
		e.stopPropagation();
		return;
	}

	e.preventDefault();
	e.stopPropagation();
	click(e.target);
	hideTooltip();
	clearTimeout(timeout);
}

function touchstart(e) {
	reset();

	const $el = e.target;
	if ($el instanceof HTMLInputElement) {
		return;
	}
	if ($el.disabled) {
		e.preventDefault();
		e.stopPropagation();
		return;
	}

	startTime = performance.now();
	$touchstart = $el;
	e.preventDefault();
	e.stopPropagation();

	contextmenuTimeout = setTimeout(() => {
		if (touchMoved) return;

		longPress = true;
		showTooltip($el, description($el.dataset.id));

		if ($el.dataset.repeat === "true") {
			contextmenu = true;
			oncontextmenu(e);
		}
	}, CONTEXT_MENU_TIMEOUT);

	if ($el.classList.contains("active")) {
		active = true;
	} else {
		$el.classList.add("active");
	}

	document.addEventListener("touchmove", touchmove);
	document.addEventListener("keyup", touchcancel);
	document.addEventListener("touchend", touchend);
	document.addEventListener("touchcancel", touchcancel);
}

/**
 * Event handler for touchmove event
 * @param {TouchEvent} e
 */
function touchmove(e) {
	if (contextmenu || touchMoved === false) return;

	const $el = e.target;
	const { $row1, $row2 } = quickTools;
	const { clientX } = e.touches[0];

	if (moveX === 0) {
		moveX = clientX;
		return;
	}

	const diff = moveX - clientX;
	if (touchMoved === undefined) {
		if (Math.abs(diff) > appSettings.value.touchMoveThreshold) {
			touchMoved = true;
		} else {
			if ($row) {
				const movedX = $row.scrollLeft % $row.clientWidth;
				// $row.scrollBy(-movedX, 0);
				// scrollBy is not working on mobile
				$row.scrollLeft -= movedX;
			}
			touchMoved = false;
			return;
		}
	}

	movedX += diff;

	if (!$row) {
		if ($row1?.contains($el)) {
			$row = $row1;
		} else if ($row2?.contains($el)) {
			$row = $row2;
		}

		slide = Number.parseInt($row.scrollLeft / $row.clientWidth, 10);
	}

	if ($row) {
		$row.style.scrollBehavior = "unset";
		$row.scrollLeft += diff;
	}

	if (!active) $touchstart.classList.remove("active");
	moveX = clientX;
}

/**
 * Event handler for touchend event
 * @param {TouchEvent} e
 */
function touchend(e) {
	const { $row1 } = quickTools;
	const $el = document.elementFromPoint(
		e.changedTouches[0].clientX,
		e.changedTouches[0].clientY,
	);

	if (touchMoved && $row) {
		$row.style.scrollBehavior = "smooth";
		let scroll = 0;
		if (movedX < 0 && movedX < -MOVE_X_THRESHOLD) {
			scroll = (slide - 1) * $row.clientWidth;
		} else if (movedX > 0 && movedX > MOVE_X_THRESHOLD) {
			scroll = (slide + 1) * $row.clientWidth;
		} else {
			scroll = slide * $row.clientWidth;
		}

		if ($row === $row1) {
			localStorage.quickToolRow1ScrollLeft = scroll;
		} else {
			localStorage.quickToolRow2ScrollLeft = scroll;
		}

		$row.scrollLeft = scroll;
		const shouldClick =
			$el === $touchstart && performance.now() - startTime < 100;
		touchcancel(e, { preserveCapture: shouldClick });
		if (shouldClick) click($el);
		return;
	}

	if ($touchstart !== $el || contextmenu || longPress) {
		touchcancel(e);
		return;
	}

	touchcancel(e, { preserveCapture: true });
	click($el);
}

/**
 *
 * @param {TouchEvent} e
 */
function touchcancel(e, { preserveCapture = false } = {}) {
	document.removeEventListener("keyup", touchcancel);
	document.removeEventListener("touchend", touchend);
	document.removeEventListener("touchcancel", touchcancel);
	document.removeEventListener("touchmove", touchmove);
	clearTimeout(timeout);
	clearTimeout(contextmenuTimeout);
	clearTouchFeedback();
	hideTooltip();
	if (!preserveCapture) discardAdapterCapture();
}

/**
 * Handler for contextmenu event
 * @param {TouchEvent|MouseEvent} e
 */
function oncontextmenu(e) {
	const $el = e.target;
	const { lock } = $el.dataset;

	if (lock === "true") {
		return; // because button with lock=true is locked when clicked so contextmenu doesn't make sense
	}

	const { editor, activeFile } = editorManager;

	if (isClickMode && appSettings.value.vibrateOnTap) {
		haptic(config.VIBRATION_TIME_LONG);
		$el.classList.add("active");
	}

	const dispatchEventWithTimeout = () => {
		if (time > 50) {
			time -= 10;
		}
		click($el);
		timeout = setTimeout(dispatchEventWithTimeout, time);
	};

	if (activeFile.focused && !quickToolsAdapters.has()) {
		focusEditorIfEditable(editor);
	}
	dispatchEventWithTimeout();
}

/**
 * Executes the action associated with the button
 * @param {HTMLElement} $el
 */
function click($el) {
	if ($el.disabled) {
		discardAdapterCapture();
		return;
	}

	$el.classList.add("click");
	clearTimeout($el.dataset.timeout);
	$el.dataset.timeout = setTimeout(() => {
		$el.classList.remove("click");
	}, 300);

	if (appSettings.value.vibrateOnTap) {
		haptic(config.VIBRATION_TIME);
	}

	const { action } = $el.dataset;
	if (!action) {
		discardAdapterCapture();
		return;
	}

	let { value } = $el.dataset;

	if (!value) {
		value = $el.value;
	}

	try {
		actions(action, value);
	} finally {
		discardAdapterCapture();
	}
}

function scheduleUpdateQuickToolsState() {
	setTimeout(updateQuickToolsState, 0);
}

function updateQuickToolsState() {
	const { $footer } = quickTools;

	if (editorManager.activeFile?.isUnsaved) {
		$footer.setAttribute("data-unsaved", "true");
	} else {
		$footer.removeAttribute("data-unsaved");
	}

	updateHistoryButtons();
}

function updateHistoryButtons() {
	if (quickToolsAdapters.has()) {
		for (const command of ["undo", "redo"]) {
			updateHistoryButton(
				command,
				!quickToolsAdapters.available({ type: "command", command }),
			);
		}
		return;
	}
	const { editor, activeFile } = editorManager;
	const disabled = !editor || activeFile?.type !== "editor";

	updateHistoryButton("undo", disabled || undoDepth(editor.state) === 0);
	updateHistoryButton("redo", disabled || redoDepth(editor.state) === 0);
}

function updateHistoryButton(id, disabled) {
	const buttons = new Set();

	for (const $container of [
		quickTools.$footer,
		quickTools.$row1,
		quickTools.$row2,
	]) {
		$container?.querySelectorAll(`[data-id="${id}"]`)?.forEach(($button) => {
			buttons.add($button);
		});
	}

	buttons.forEach(($button) => {
		$button.disabled = disabled;
		$button.setAttribute("aria-disabled", String(disabled));
	});
}
