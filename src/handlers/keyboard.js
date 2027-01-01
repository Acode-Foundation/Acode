import { runScopeHandlers } from "@codemirror/view";
import { CHORD_TIMEOUT, isChordStart } from "cm/chordShortcuts";
import platform from "lib/platform";
import { setBannerKeyboardVisible } from "lib/startAd";
import {
	getSystemConfiguration,
	HARDKEYBOARDHIDDEN_NO,
} from "lib/systemConfiguration";
import KeyboardEvent from "utils/keyboardEvent";
import windowResize from "./windowResize";

/**
 * Keyboard event list
 * @typedef {'key'|'keyboardShow'|'keyboardHide'|'keyboardShowStart'|'keyboardHideStart'} KeyboardEventName
 */

// Assuming that keyboard height is at least 200px
let MIN_KEYBOARD_HEIGHT = 100;
const event = {
	key: [],
	keyboardShow: [],
	keyboardHide: [],
	keyboardShowStart: [],
	keyboardHideStart: [],
};

let escKey = false;
let escResetTimeout = null;
let softKeyboardHeight = 0;
let windowHeight = window.innerHeight;
let currentWindowHeight = windowHeight;
/** When a key press outside the editor started a shortcut of two */
let chordStartedAt = Number.NEGATIVE_INFINITY;

export const keydownState = {
	/**
	 * Get esc key state
	 * @returns {boolean}
	 */
	get esc() {
		return escKey;
	},
	/**
	 * Set esc key state
	 * @param {boolean} val
	 */
	set esc(val) {
		escKey = val;
		if (!val) return;
		clearTimeout(escResetTimeout);
		escResetTimeout = setTimeout(() => {
			escKey = false;
		}, 500);
	},
};

/**
 * Handles keyboard events
 * @param {KeyboardEvent} e
 */
export default function keyboardHandler(e) {
	// Inside a tab page's shadow DOM, e.target is the page instead of the input.
	const path = e.composedPath();
	const [$target] = path;
	const { key, keyCode, ctrlKey, shiftKey, altKey, metaKey } = e;
	const hasModifier = ctrlKey || shiftKey || altKey || metaKey;
	const isModifierKey = ["Control", "Alt", "Meta", "Shift"].includes(key);
	const isFunctionKey = !hasModifier && /^F\d+$/.test(key);
	const isChordEnd =
		!isModifierKey && Date.now() - chordStartedAt < CHORD_TIMEOUT;
	if (!isModifierKey) chordStartedAt = Number.NEGATIVE_INFINITY;

	if (shouldIgnoreEditorShortcutTarget($target)) {
		keydownState.esc = key === "Escape";
		const isInTabPage = $target !== e.target;
		const isShortcut = ctrlKey || altKey || metaKey || isFunctionKey;
		if (isInTabPage && (isShortcut || isChordEnd)) runAppShortcut(e);
		return;
	}

	const isOtherTab = window.editorManager?.activeFile?.type !== "editor";
	if (isFunctionKey && !isChordEnd && isOtherTab) {
		// The hidden editor must not get keys pressed in another tab.
		runAppShortcut(e);
		return;
	}
	if (!hasModifier && !isFunctionKey && !isChordEnd) return;
	if (isModifierKey) return;

	const target = window.editorManager?.editor?.contentDOM;
	if (!target) return;

	// Physical keyboard events already reaching CodeMirror should not be
	// re-dispatched from the document listener.
	if (path.includes(target)) return;

	const event = KeyboardEvent("keydown", {
		key,
		keyCode,
		ctrlKey,
		shiftKey,
		altKey,
		metaKey,
	});
	if (!isChordEnd && isChordStart(e)) chordStartedAt = Date.now();
	if (isChordEnd) e.preventDefault();
	target?.dispatchEvent?.(event);
}

/**
 * Runs a shortcut that doesn't need the editor, such as save or close tab, from
 * an input of a tab page. The others stay with the input.
 * @param {KeyboardEvent} e
 */
function runAppShortcut(e) {
	const editor = window.editorManager?.editor;
	if (!editor || e.defaultPrevented) return;
	const isStart = isChordStart(e);
	if (!runScopeHandlers(editor, e, "app")) return;
	if (isStart) chordStartedAt = Date.now();
	e.preventDefault();
}

/**
 * Returns true when a keyboard event target should keep the shortcut local
 * instead of forwarding it into the editor.
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function shouldIgnoreEditorShortcutTarget(target) {
	if (!(target instanceof Element)) return false;

	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable ||
		!!target.closest(".prompt, #palette")
	);
}

document.addEventListener("deviceready", () => {
	document.addEventListener("admob.banner.size", async (event) => {
		const { height } = event.size;
		MIN_KEYBOARD_HEIGHT = height + 10;
	});

	windowResize.on("resizeStart", async () => {
		// The configuration can arrive after the resize ends, so compare now.
		const heightChange = window.innerHeight - currentWindowHeight;
		currentWindowHeight = window.innerHeight;

		const { keyboardHeight, hardKeyboardHidden } =
			await getSystemConfiguration();
		const externalKeyboard =
			!platform.isIOS && hardKeyboardHidden === HARDKEYBOARDHIDDEN_NO;

		if (heightChange < 0) {
			// height decreasing
			softKeyboardHeight =
				keyboardHeight > MIN_KEYBOARD_HEIGHT ? keyboardHeight : 0;
			if (!externalKeyboard && softKeyboardHeight) {
				toggleBannerAd(false);
				emit("keyboardShowStart");
			}
		} else if (heightChange > 0) {
			// height increasing
			if (!externalKeyboard && softKeyboardHeight) {
				toggleBannerAd(true);
				emit("keyboardHideStart");
			}
		}
	});

	windowResize.on("resize", async () => {
		currentWindowHeight = window.innerHeight;

		if (currentWindowHeight > windowHeight) {
			windowHeight = currentWindowHeight;
		}

		const { hardKeyboardHidden, keyboardHeight } =
			await getSystemConfiguration();
		const externalKeyboard =
			!platform.isIOS && hardKeyboardHidden === HARDKEYBOARDHIDDEN_NO;
		if (platform.isIOS && keyboardHeight > MIN_KEYBOARD_HEIGHT) {
			softKeyboardHeight = keyboardHeight;
		}

		if (externalKeyboard || !softKeyboardHeight) return;

		const keyboardHiddenYes = platform.isIOS
			? keyboardHeight <= MIN_KEYBOARD_HEIGHT
			: windowHeight <= window.innerHeight;

		if (keyboardHiddenYes) {
			emit("keyboardHide");
			if (platform.isIOS) softKeyboardHeight = 0;
		} else {
			emit("keyboardShow");
		}

		focusBlurEditor(keyboardHiddenYes);
	});
});

/**
 * Add event listener for keyboard event.
 * @param {KeyboardEventName} eventName
 * @param {Function} callback
 * @returns
 */
keyboardHandler.on = (eventName, callback) => {
	if (!event[eventName]) return;
	event[eventName].push(callback);
};

/**
 * Remove event listener for keyboard event.
 * @param {KeyboardEventName} eventName
 * @param {Function} callback
 * @returns
 */
keyboardHandler.off = (eventName, callback) => {
	if (!event[eventName]) return;
	event[eventName] = event[eventName].filter((cb) => cb !== callback);
};

/**
 * Emit keyboard event.
 * @param {KeyboardEventName} eventName
 * @returns
 */
function emit(eventName) {
	if (!event[eventName]) return;
	event[eventName].forEach((cb) => cb());
}

/**
 * Blur regular inputs when the soft keyboard is dismissed.
 * Keep CodeMirror focused so its cursor remains visible after keyboard close.
 * @param {boolean} keyboardHidden
 * @returns
 */
function focusBlurEditor(keyboardHidden) {
	if (!keyboardHidden) return;

	const activeElement = document.activeElement;
	const editorContent = window.editorManager?.editor?.contentDOM;
	if (
		editorContent &&
		(activeElement === editorContent || editorContent.contains(activeElement))
	) {
		return;
	}

	activeElement?.blur();
}

/**
 * Show ad if keyboard is hidden and ad is active, hide ad otherwise.
 * @param {boolean} keyboardHidden
 */
function toggleBannerAd(keyboardHidden) {
	setBannerKeyboardVisible(!keyboardHidden);
}
