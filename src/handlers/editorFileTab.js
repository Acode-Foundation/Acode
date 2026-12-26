import { focusEditorIfEditable } from "cm/editorReadOnly";
import openTabContextMenu from "handlers/tabContextMenu";
import config from "lib/config";
import settings from "lib/settings";
import { animate } from "motion";
import haptic from "utils/haptic";

const opts = { passive: false };

/**
 * How far the pointer must travel before a long press counts as a drag
 * instead of a tab context menu request.
 */
const DRAG_MENU_SLOP = 8;

/**
 * Clone of tab being dragged
 * @type {HTMLDivElement}
 */
let $tabClone = null;
/**
 * Selected tab element
 * @type {HTMLDivElement}
 */
let $tab = null;
/**
 * Tab container element
 * @type {HTMLDivElement}
 */
let $parent = null;
let $originParent = null;
let draggedFile = null;
let allowPaneTransfer = true;

let MAX_SCROLL = 0;
let MIN_SCROLL = 0;

/**
 * Cached tab top position to avoid dom access
 * @type {number}
 */
let tabTop = 0;
/**
 * Cached tab left position to avoid dom access
 * @type {number}
 */
let tabLeft = 0;
/**
 * Stores the offset of tab from pointer
 * @type {number}
 */
let offsetX = 0;
/**
 * Stores the offset of tab from pointer
 * @type {number}
 */
let offsetY = 0;
/**
 * Caches the width of tab to avoid dom access
 * @type {number}
 */
let tabWidth = 0;
/**
 * Caches the left position of parent to avoid dom access
 * @type {number}
 */
let parentLeft = 0;
/**
 * Caches the right position of parent to avoid dom access
 * @type {number}
 */
let parentRight = 0;
/**
 * Animation frame id
 * @type {number}
 */
let animationFrame = null;
/**
 * @type {number}
 */
let prevScrollLeft = 0;
/**
 * The original next sibling of the dragged tab.
 * @type {Element|null}
 */
let initialNextSibling = null;
let didReorder = false;
let dragSessionId = 0;
/**
 * Whether the pointer moved far enough during this drag session to count as a
 * real drag. When the drag session ends without any drag, the tab context
 * menu is shown instead.
 * @type {boolean}
 */
let didDrag = false;
/**
 * Pointer position where the current drag session started.
 * @type {number}
 */
let dragOriginX = 0;
/**
 * Pointer position where the current drag session started.
 * @type {number}
 */
let dragOriginY = 0;

const MIN_SCROLL_SPEED = 2;
const MAX_SCROLL_SPEED = 14;
const REORDER_DURATION_SECONDS = 0.28;
const RELEASE_DURATION_SECONDS = 0.25;
const SPRING_EASING = [0.2, 1, 0.4, 1];

/** @type {WeakMap<HTMLElement, {cancel?: function(): void}>} */
const reorderAnimations = new WeakMap();

/**
 * Handles file drag
 * @param {MouseEvent} e
 */
export default function startDrag(e) {
	const { clientX, clientY } = getClientPos(e);
	const { editor, activeFile } = editorManager;

	dragOriginX = clientX;
	dragOriginY = clientY;
	didDrag = false;

	if (activeFile.focusedBefore) {
		focusEditorIfEditable(editor);
	}

	if (settings.value.vibrateOnTap) {
		haptic(config.VIBRATION_TIME);
	}

	$tab = e.currentTarget || e.target.closest?.(".tile") || e.target;
	$parent = $tab.parentElement;
	$originParent = $parent;
	draggedFile = editorManager.files.find((file) => file.tab === $tab) || null;
	allowPaneTransfer =
		!!draggedFile && !(draggedFile.isPanePlaceholder && !draggedFile.isUnsaved);
	$tabClone = $tab.cloneNode(true);
	initialNextSibling = $tab.nextElementSibling;
	didReorder = false;
	dragSessionId += 1;

	const rect = $tab.getBoundingClientRect();
	const parentRect = $parent.getBoundingClientRect();

	/**
	 * Setting offset of tab from pointer
	 * this is used to set the position of tab when dragging
	 * so tab moves with pointer but not snapped to top left corner
	 * of the tab because setting translate will move the tab to
	 * clientX, clientY position, it's like virtual transform origin.
	 *
	 * (rect.x, rect.y) is the position of the tab
	 *     __________________
	 *    |    * (pointer)   | clientY - rect.y
	 *    |__________________|
	 *    <----> clientX - rect.x
	 */
	offsetX = clientX - rect.x;
	offsetY = clientY - rect.y;

	tabLeft = rect.left;
	tabWidth = rect.width;
	parentLeft = parentRect.left;
	parentRight = parentRect.right;

	MAX_SCROLL = $parent.scrollWidth - parentRect.width;
	MIN_SCROLL = 0;

	// setup the cloned tab
	$tabClone.classList.add("drag");
	$tabClone.style.height = `${rect.height}px`;
	$tabClone.style.width = `${rect.width}px`;
	$tabClone.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
	$tab.style.opacity = "0.35";
	$tab.dataset.editorTabDragging = "true";
	app.append($tabClone);
	$tab.click();

	document.addEventListener("mousemove", onDrag, opts);
	document.addEventListener("touchmove", onDrag, opts);
	document.addEventListener("mouseup", releaseDrag, opts);
	document.addEventListener("touchend", releaseDrag, opts);
	document.addEventListener("pointerup", releaseDrag, opts);
	document.addEventListener("touchcancel", cancelDrag, opts);
	document.addEventListener("pointercancel", cancelDrag, opts);
	document.addEventListener("appbackground", cancelDrag);
	document.addEventListener("mouseleave", releaseDrag, opts);

	prevScrollLeft = $parent.scrollLeft;
	$parent.addEventListener("scroll", preventDefaultScroll, opts);
}

/**
 * On mouse or touch move
 * @param {MouseEvent|TouchEvent} e
 * @returns
 */
function onDrag(e) {
	if (e instanceof Event) {
		e.preventDefault();
		e.stopPropagation();
		e.stopImmediatePropagation();
	}

	const { clientX, clientY } = getClientPos(e);

	if (
		!didDrag &&
		(Math.abs(clientX - dragOriginX) > DRAG_MENU_SLOP ||
			Math.abs(clientY - dragOriginY) > DRAG_MENU_SLOP)
	) {
		didDrag = true;
	}

	tabLeft = clientX - offsetX;
	tabTop = clientY - offsetY;

	$tabClone.style.transform = `translate3d(${tabLeft}px, ${tabTop}px, 0)`;
	updateDragPreview(clientX, clientY);

	if ($parent.scrollWidth === $parent.clientWidth) return;

	const scroll = getScroll();
	// if can scroll and already scrolling return
	// or if can't scroll and not scrolling return
	if (!!scroll === !!animationFrame) return;
	// if can't scroll and scrolling clear interval
	if (!scroll && animationFrame) {
		cancelAnimationFrame(animationFrame);
		animationFrame = null;
		return;
	}

	scrollContainer();
}

/**
 * Cancels the drag
 * @param {MouseEvent} e
 */
function releaseDrag(e) {
	const { clientX, clientY } = getClientPos(e);

	// A long press (or right click) that ends without moving the pointer is a
	// request for the tab context menu, not a drag.
	const openContextMenu =
		!didDrag &&
		!!draggedFile &&
		(e.type === "mouseup" || e.type === "touchend" || e.type === "pointerup");

	if (openContextMenu) {
		const file = draggedFile;
		finishDrag(false);
		openTabContextMenu(file);
		return;
	}

	/**@type {HTMLDivElement} target tab */
	const $target = document.elementFromPoint(clientX, clientY);
	const isPathDropTarget = isFilePathDropTarget($target);
	const $dropParent = isPathDropTarget
		? null
		: getDropTabList(clientX, clientY);
	if ($dropParent && $dropParent !== $parent) {
		moveDragToParent($dropParent);
	}
	const shouldCommitReorder =
		!!$dropParent && ($parent.contains($target) || $dropParent === $parent);

	if (shouldCommitReorder) {
		updateDragPreview(clientX, clientY);
		if ($parent !== $originParent) {
			commitPaneTransfer();
		} else if (didReorder) {
			updateFileList($parent);
		}
	} else if (isPathDropTarget) {
		insertDraggedFilePath($target, clientX, clientY);
	}

	const shouldSettleClone = shouldCommitReorder || didReorder;

	if (!shouldCommitReorder && didReorder) {
		restoreInitialTabPosition();
	}

	finishDrag(shouldSettleClone);
}

function cancelDrag() {
	if (didReorder) restoreInitialTabPosition();
	finishDrag(false);
}

function finishDrag(shouldSettleClone) {
	const dragState = getCurrentDragState();
	cancelAnimationFrame(animationFrame);

	document.removeEventListener("mousemove", onDrag, opts);
	document.removeEventListener("touchmove", onDrag, opts);
	document.removeEventListener("mouseup", releaseDrag, opts);
	document.removeEventListener("touchend", releaseDrag, opts);
	document.removeEventListener("pointerup", releaseDrag, opts);
	document.removeEventListener("touchcancel", cancelDrag, opts);
	document.removeEventListener("pointercancel", cancelDrag, opts);
	document.removeEventListener("appbackground", cancelDrag);
	document.removeEventListener("mouseleave", releaseDrag, opts);

	$parent.removeEventListener("scroll", preventDefaultScroll);

	if (shouldSettleClone) {
		const rect = dragState.tab.getBoundingClientRect();
		let cleaned = false;
		let cleanupTimeout = null;
		const safeCleanup = () => {
			if (cleaned) return;
			cleaned = true;
			if (cleanupTimeout) clearTimeout(cleanupTimeout);
			cleanupDrag(dragState);
		};
		animate(
			dragState.tabClone,
			{ transform: `translate3d(${rect.left}px, ${rect.top}px, 0)` },
			{
				duration: document.body.classList.contains("no-animation")
					? 0
					: RELEASE_DURATION_SECONDS,
				ease: SPRING_EASING,
			},
		)
			.then(safeCleanup)
			.catch(safeCleanup);
		cleanupTimeout = setTimeout(safeCleanup, 500);
		return;
	}

	cleanupDrag(dragState);
}

function getCurrentDragState() {
	return {
		id: dragSessionId,
		tab: $tab,
		tabClone: $tabClone,
	};
}

function cleanupDrag(state = getCurrentDragState()) {
	const isCurrentDrag =
		state.id === dragSessionId &&
		state.tabClone &&
		state.tabClone === $tabClone;
	const isSameTabInNewDrag = !isCurrentDrag && state.tab && state.tab === $tab;

	if (state.tab && !isSameTabInNewDrag) {
		state.tab.style.opacity = "";
		delete state.tab.dataset.editorTabDragging;
	}

	state.tabClone?.remove();

	if (!isCurrentDrag) return;

	editorManager.syncOpenFileList?.();
	$tabClone = null;
	$originParent = null;
	draggedFile = null;
	allowPaneTransfer = true;
	initialNextSibling = null;
	didReorder = false;
	didDrag = false;
	dragOriginX = 0;
	dragOriginY = 0;
}

function preventDefaultScroll() {
	this.scrollLeft = prevScrollLeft;
}

function updateDragPreview(clientX, clientY) {
	const $target = document.elementFromPoint(clientX, clientY);
	const $dropParent = getDropTabList(clientX, clientY);
	if ($dropParent && $dropParent !== $parent) {
		moveDragToParent($dropParent);
	}

	if (!$target || $target === $tab || $tab.contains($target)) {
		return;
	}

	const $targetTab = $target.closest(".tile");
	if (!$targetTab || !$parent.contains($targetTab)) {
		return;
	}

	const rect = $targetTab.getBoundingClientRect();
	const midX = rect.left + rect.width / 2;
	const pointerX = tabLeft + tabWidth / 2;
	const $nextSibling = $targetTab.nextElementSibling;
	const $insertBefore = midX < pointerX ? $nextSibling : $targetTab;

	if ($insertBefore === $tab || $tab.nextElementSibling === $insertBefore)
		return;

	reorderTab($insertBefore);
	didReorder = true;
}

function restoreInitialTabPosition() {
	if ($parent !== $originParent) {
		moveDragToParent($originParent, initialNextSibling);
		return;
	}

	reorderTab(
		initialNextSibling?.parentElement === $parent ? initialNextSibling : null,
	);
}

function moveDragToParent($nextParent, $insertBefore = null) {
	if (!$nextParent || $nextParent === $parent) return;

	const previousParents = [$parent, $nextParent].filter(Boolean);
	const previousRects = captureVisualPositionsForParents(previousParents);
	$parent.removeEventListener("scroll", preventDefaultScroll, opts);

	if ($insertBefore?.parentElement === $nextParent) {
		$nextParent.insertBefore($tab, $insertBefore);
	} else {
		$nextParent.appendChild($tab);
	}

	previousParents.forEach(($list) => animateTabReorder($list, previousRects));
	$parent = $nextParent;
	updateParentMetrics();
	prevScrollLeft = $parent.scrollLeft;
	$parent.addEventListener("scroll", preventDefaultScroll, opts);
	didReorder = true;
}

function commitPaneTransfer() {
	const targetPane = $parent?.__editorPane;
	if (!targetPane || !draggedFile || !allowPaneTransfer) return;

	const index = [...$parent.children].indexOf($tab);
	editorManager.moveFileToPane?.(draggedFile, targetPane, {
		activate: true,
		index,
	});
	editorManager.updatePaneFileOrderFromTabs?.($parent, { draggedFile });
}

function reorderTab($insertBefore) {
	const previousRects = captureVisualPositions($parent);

	if ($insertBefore) {
		$parent.insertBefore($tab, $insertBefore);
	} else {
		$parent.appendChild($tab);
	}

	animateTabReorder($parent, previousRects);
}

/**
 * Captures where each tab visually is right now (including mid-animation
 * transforms via WAAPI), so the FLIP delta is calculated from the visual
 * position rather than the DOM layout position.
 * @param {HTMLElement} $parent
 * @returns {Map<HTMLElement, DOMRect>}
 */
function captureVisualPositions($parent) {
	return new Map(
		[...$parent.children].map(($child) => [
			$child,
			$child.getBoundingClientRect(),
		]),
	);
}

function captureVisualPositionsForParents(parents) {
	const rects = new Map();
	parents.forEach(($list) => {
		if (!$list) return;
		for (const $child of $list.children) {
			rects.set($child, $child.getBoundingClientRect());
		}
	});
	return rects;
}

function updateParentMetrics() {
	const parentRect = $parent.getBoundingClientRect();
	parentLeft = parentRect.left;
	parentRight = parentRect.right;
	MAX_SCROLL = $parent.scrollWidth - parentRect.width;
	MIN_SCROLL = 0;
}

function getDropTabList(clientX, clientY) {
	const $target = document.elementFromPoint(clientX, clientY);
	const $tabList =
		$target?.closest?.(".open-file-list") ||
		$target?.closest?.(".file-list > ul");
	if (isValidDropTabList($tabList)) return $tabList;

	if (isFilePathDropTarget($target)) return null;

	const pane = $target?.closest?.(".editor-pane")?.__editorPane;
	if (pane?.tabList !== $parent && isValidDropTabList(pane?.tabList)) {
		return pane.tabList;
	}

	return null;
}

function isFilePathDropTarget($target) {
	return !!(
		$target &&
		($target.tagName === "INPUT" ||
			$target.tagName === "TEXTAREA" ||
			$target.isContentEditable ||
			$target.closest(".cm-editor"))
	);
}

function insertDraggedFilePath($target, clientX, clientY) {
	const filePath = draggedFile?.uri || editorManager.activeFile?.uri;
	if (!filePath) return;

	if ($target.closest(".cm-editor")) {
		const view =
			$target.closest(".editor-pane")?.__editorPane?.editor ||
			editorManager.editor;
		view.dispatch(view.state.replaceSelection(filePath));
	} else if ($target.isContentEditable) {
		insertTextIntoContentEditable($target, filePath, clientX, clientY);
	} else {
		insertTextIntoInput($target, filePath);
	}
}

function insertTextIntoContentEditable($target, text, clientX, clientY) {
	const $editable = getContentEditableRoot($target);
	const range = getContentEditableRange($editable, clientX, clientY);
	const selection = document.getSelection();

	if (!range || !selection) {
		$editable.append(document.createTextNode(text));
		$editable.dispatchEvent(createInputEvent(text));
		return;
	}

	focusWithoutScrolling($editable);
	selection.removeAllRanges();
	selection.addRange(range);

	if (
		typeof document.execCommand === "function" &&
		document.queryCommandSupported?.("insertText")
	) {
		const inserted = document.execCommand("insertText", false, text);
		if (inserted) return;
	}

	range.deleteContents();
	const textNode = document.createTextNode(text);
	range.insertNode(textNode);
	range.setStartAfter(textNode);
	range.collapse(true);
	selection.removeAllRanges();
	selection.addRange(range);
	$editable.dispatchEvent(createInputEvent(text));
}

function getContentEditableRoot($target) {
	let $editable = $target;
	while ($editable.parentElement?.isContentEditable) {
		$editable = $editable.parentElement;
	}

	return $editable;
}

function focusWithoutScrolling($target) {
	try {
		$target.focus({ preventScroll: true });
	} catch {
		$target.focus();
	}
}

function getContentEditableRange($target, clientX, clientY) {
	const range = getCaretRangeFromPoint(clientX, clientY);
	if (range && isRangeInsideElement(range, $target)) return range;

	const selection = document.getSelection();
	if (selection?.rangeCount) {
		const selectionRange = selection.getRangeAt(0);
		if (isRangeInsideElement(selectionRange, $target)) {
			return selectionRange.cloneRange();
		}
	}

	const fallbackRange = document.createRange();
	fallbackRange.selectNodeContents($target);
	fallbackRange.collapse(false);
	return fallbackRange;
}

function getCaretRangeFromPoint(clientX, clientY) {
	const caretRange = document.caretRangeFromPoint?.(clientX, clientY);
	if (caretRange) return caretRange;

	const caretPosition = document.caretPositionFromPoint?.(clientX, clientY);
	if (!caretPosition) return null;

	const range = document.createRange();
	range.setStart(caretPosition.offsetNode, caretPosition.offset);
	range.collapse(true);
	return range;
}

function isRangeInsideElement(range, $element) {
	const { commonAncestorContainer } = range;
	return (
		commonAncestorContainer === $element ||
		$element.contains(commonAncestorContainer)
	);
}

function insertTextIntoInput($target, text) {
	const value = $target.value || "";
	const start = getInputSelectionOffset(
		$target,
		"selectionStart",
		value.length,
	);
	const end = getInputSelectionOffset($target, "selectionEnd", start);

	if (typeof $target.setRangeText === "function") {
		try {
			$target.setRangeText(text, start, end, "end");
		} catch {
			$target.value = `${value}${text}`;
		}
	} else {
		const nextValue = `${value.slice(0, start)}${text}${value.slice(end)}`;
		$target.value = nextValue;
		setInputSelectionOffset($target, start + text.length);
	}

	$target.dispatchEvent(createInputEvent(text));
}

function getInputSelectionOffset($target, key, fallback) {
	try {
		return typeof $target[key] === "number" ? $target[key] : fallback;
	} catch {
		return fallback;
	}
}

function setInputSelectionOffset($target, offset) {
	try {
		$target.selectionStart = $target.selectionEnd = offset;
	} catch {
		return;
	}
}

function createInputEvent(text) {
	if (typeof InputEvent === "function") {
		return new InputEvent("input", {
			bubbles: true,
			cancelable: false,
			data: text,
			inputType: "insertText",
		});
	}

	return new Event("input", { bubbles: true, cancelable: false });
}

function isValidDropTabList($tabList) {
	if (!$tabList) return false;
	if ($tabList === $originParent) return true;
	if (!$tabList.__editorPane) return false;
	if (!allowPaneTransfer) return false;
	return $tabList.getClientRects().length > 0;
}

/**
 * Animates the visual change after the DOM order is updated using FLIP.
 * Uses Motion for reliable mid-animation compositing and to respect the
 * app's no-animation setting.
 * @param {HTMLElement} $parent
 * @param {Map<HTMLElement, DOMRect>} previousRects
 */
function animateTabReorder($parent, previousRects) {
	for (const $child of $parent.children) {
		if ($child === $tab) continue;

		const oldAnim = reorderAnimations.get($child);
		if (oldAnim) {
			oldAnim.cancel?.();
			reorderAnimations.delete($child);
			$child.style.transform = "";
		}

		const previousRect = previousRects.get($child);
		if (!previousRect) continue;

		const currentRect = $child.getBoundingClientRect();
		const deltaX = previousRect.left - currentRect.left;
		const deltaY = previousRect.top - currentRect.top;

		if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) continue;

		const anim = animate(
			$child,
			{
				transform: [
					`translate3d(${deltaX}px, ${deltaY}px, 0)`,
					"translate3d(0, 0, 0)",
				],
			},
			{
				duration: document.body.classList.contains("no-animation")
					? 0
					: REORDER_DURATION_SECONDS,
				ease: SPRING_EASING,
			},
		);
		reorderAnimations.set($child, anim);

		const cleanup = () => {
			if (reorderAnimations.get($child) === anim) {
				$child.style.transform = "";
				reorderAnimations.delete($child);
			}
		};

		anim.then(cleanup).catch(cleanup);
	}
}

/**
 * Scrolls the container using animation frame
 */
function scrollContainer() {
	return step();

	function step() {
		const scroll = getScroll();
		if (!scroll) return;
		prevScrollLeft = $parent.scrollLeft += scroll;
		animationFrame = requestAnimationFrame(step);
	}
}

/**
 * Gets the client position from the event
 * @param {MouseEvent & TouchEvent} e
 * @returns {MouseEvent}
 */
function getClientPos(e) {
	const { touches, changedTouches } = e;

	let { clientX = 0, clientY = 0 } = e;

	if (touches?.length) {
		const [touch] = touches;
		clientX = touch.clientX;
		clientY = touch.clientY;
	} else if (changedTouches?.length) {
		const [touch] = changedTouches;
		clientX = touch.clientX;
		clientY = touch.clientY;
	}

	return { clientX, clientY };
}

/**
 * Update the position of the file list
 * @param {HTMLElement} $parent
 */
function updateFileList($parent) {
	if (typeof editorManager.updatePaneFileOrderFromTabs === "function") {
		if (editorManager.updatePaneFileOrderFromTabs($parent, { draggedFile }))
			return;
	}

	const pinnedCount = editorManager.files.filter((file) => file.pinned).length;
	const children = [...$parent.children];
	const newFileList = [];
	for (let el of children) {
		for (let file of editorManager.files) {
			if (file.tab === el) {
				newFileList.push(file);
				break;
			}
		}
	}

	editorManager.files = newFileList;

	const localDraggedFile = newFileList.find((file) => file.tab === $tab);
	if (localDraggedFile) {
		const draggedIndex = newFileList.indexOf(localDraggedFile);
		let nextPinnedState;

		if (!localDraggedFile.pinned && draggedIndex < pinnedCount) {
			nextPinnedState = true;
		} else if (localDraggedFile.pinned && draggedIndex >= pinnedCount) {
			nextPinnedState = false;
		}

		if (nextPinnedState !== undefined) {
			localDraggedFile.setPinnedState(nextPinnedState, { reorder: false });
			if (typeof editorManager.normalizePinnedTabOrder === "function") {
				editorManager.normalizePinnedTabOrder(editorManager.files);
			}
		}
	}
}

/**
 * Checks if the tab is going to scroll and returns the scroll value
 */
function getScroll() {
	const tabRight = tabLeft + tabWidth;
	const scrollX = $parent.scrollLeft;

	/**@type {number} scroll value */
	let scroll = 0;

	// tab right should be greater than parent right
	const rightDiff = tabRight - parentRight;
	// tab left should be less than parent left
	const leftDiff = parentLeft - tabLeft;

	const scrollSpeed = (diff) => {
		const t = Math.min(diff / tabWidth, 1);
		const eased = t * t;
		return MIN_SCROLL_SPEED + eased * (MAX_SCROLL_SPEED - MIN_SCROLL_SPEED);
	};

	if (leftDiff > 0 && scrollX > MIN_SCROLL) {
		scroll = -scrollSpeed(leftDiff);
	} else if (rightDiff > 0 && scrollX < MAX_SCROLL) {
		scroll = scrollSpeed(rightDiff);
	}

	return scroll;
}
