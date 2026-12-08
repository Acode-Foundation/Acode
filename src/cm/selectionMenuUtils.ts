export interface SelectionMenuItem {
	id?: string;
	mode?: "selected" | "all";
	readOnly?: boolean;
}

export interface SelectionMenuFilterOptions {
	readOnly: boolean;
	hasSelection: boolean;
}

/** The button of a menu currently held down, shared by all of that menu's buttons. */
export interface SelectionMenuPress {
	button: HTMLButtonElement | null;
}

const POINTER_MOVE_TOLERANCE = 8;
const TOUCH_END_WAIT = 100;

/** Preserve editor focus during a pointer press and activate on release. */
export function bindSelectionMenuButton(
	button: HTMLButtonElement,
	onActivate: (event: Event) => void,
	press: SelectionMenuPress = { button: null },
): void {
	let activePointerId: number | null = null;
	let pointerStart: { x: number; y: number } | null = null;
	let isTouchPress = false;
	let pendingTouchRelease: PointerEvent | null = null;
	let touchReleaseTimer: ReturnType<typeof setTimeout> | undefined;

	const stopEvent = (event: Event) => {
		event.preventDefault();
		event.stopPropagation();
	};
	const releasePointer = () => {
		if (press.button === button) press.button = null;
		activePointerId = null;
		pointerStart = null;
		button.classList.remove("is-pressed");
	};
	const clearPointer = () => {
		releasePointer();
		isTouchPress = false;
	};
	// Removing the menu on pointerup would drop the touch's touchend, letting
	// iOS WebKit place the caret wherever the tap landed in the editor below.
	const activateTouchRelease = () => {
		clearTimeout(touchReleaseTimer);
		const event = pendingTouchRelease;
		pendingTouchRelease = null;
		if (event) onActivate(event);
	};
	// A held button removed from the page never reports its release.
	const isMenuHeld = () =>
		press.button !== null &&
		(press.button === button || press.button.isConnected);
	const pointerMoved = (event: PointerEvent) => {
		if (!pointerStart) return false;
		const xDistance = event.clientX - pointerStart.x;
		const yDistance = event.clientY - pointerStart.y;
		return xDistance ** 2 + yDistance ** 2 > POINTER_MOVE_TOLERANCE ** 2;
	};

	button.addEventListener("pointerdown", (event) => {
		// iOS WebKit can keep a lost double-tap touch registered, which makes every
		// later tap a secondary pointer, so only a second simultaneous press on the
		// same menu is ignored.
		if (event.isPrimary === false && isMenuHeld()) return;
		if (event.pointerType === "mouse" && event.button !== 0) return;
		activateTouchRelease();
		activePointerId = event.pointerId;
		press.button = button;
		pointerStart = { x: event.clientX, y: event.clientY };
		isTouchPress = event.pointerType === "touch";
		button.classList.add("is-pressed");
		stopEvent(event);
		try {
			button.setPointerCapture?.(event.pointerId);
		} catch {
			// Pointer capture is optional in older Android WebViews.
		}
	});

	button.addEventListener("pointermove", (event) => {
		if (event.pointerId !== activePointerId || !pointerStart) return;
		if (pointerMoved(event)) clearPointer();
	});

	button.addEventListener("pointerup", (event) => {
		if (event.pointerId !== activePointerId || !pointerStart) return;
		const moved = pointerMoved(event);
		const wasTouchPress = isTouchPress;
		clearPointer();
		stopEvent(event);
		if (moved) return;
		if (!wasTouchPress) {
			onActivate(event);
			return;
		}
		pendingTouchRelease = event;
		touchReleaseTimer = setTimeout(activateTouchRelease, TOUCH_END_WAIT);
	});

	// A cancelled touch can still be a tap WebKit claimed, which only its
	// emulated mousedown reports, so the press stays a touch press until then.
	button.addEventListener("pointercancel", releasePointer);
	button.addEventListener("lostpointercapture", releasePointer);
	// iOS WebKit follows a tap with emulated mouse events after the menu has
	// closed, which would land on the editor underneath and move the caret.
	button.addEventListener(
		"touchend",
		(event) => {
			if (event.cancelable) event.preventDefault();
			activateTouchRelease();
		},
		{ passive: false },
	);
	button.addEventListener("mousedown", (event) => {
		event.preventDefault();
		// iOS WebKit sometimes claims a tap without sending pointerup, leaving
		// only this emulated mousedown to mark the end of the touch press.
		if (!isTouchPress) return;
		clearPointer();
		onActivate(event);
	});
	button.addEventListener("click", (event) => {
		stopEvent(event);
		if (event.detail === 0) onActivate(event);
	});
}

/** Filter selection actions using Acode's read-only and selection rules. */
export function filterSelectionMenuItems<T extends SelectionMenuItem>(
	items: readonly T[],
	options: SelectionMenuFilterOptions,
): T[] {
	const { readOnly, hasSelection } = options;
	return items.filter((item) => {
		if (readOnly && !item.readOnly) return false;
		if (hasSelection && !["selected", "all"].includes(item.mode ?? "all")) {
			return false;
		}
		if (!hasSelection && item.mode === "selected") return false;
		return true;
	});
}

const SELECTION_PRIMARY_ACTIONS = new Set([
	"copy",
	"cut",
	"paste",
	"select-all",
]);
const CARET_PRIMARY_ACTIONS = new Set(["paste", "select-all"]);

/** Keep the touch toolbar compact by moving secondary/plugin actions into More. */
export function partitionSelectionMenuItems<T extends SelectionMenuItem>(
	items: readonly T[],
	options: Pick<SelectionMenuFilterOptions, "hasSelection">,
): { primary: T[]; overflow: T[] } {
	const primaryIds = options.hasSelection
		? SELECTION_PRIMARY_ACTIONS
		: CARET_PRIMARY_ACTIONS;
	const primary: T[] = [];
	const overflow: T[] = [];

	for (const item of items) {
		(primaryIds.has(item.id ?? "") ? primary : overflow).push(item);
	}

	return { primary, overflow };
}
