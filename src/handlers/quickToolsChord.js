import {
	CHORD_TIMEOUT,
	findShortcutCommand,
	startsChord,
} from "cm/chordShortcuts";
import { executeCommand } from "cm/commandRegistry";
import { canonicalizeKeyBinding } from "cm/keyBindingUtils";
import { getQuickToolCombo } from "cm/quickToolsModifierKeys";

/** @type {{ view: object, file: object, key: string, time: number } | null} */
let started = null;

/**
 * Remembers a key press that starts a shortcut of two. CodeMirror can't do it,
 * as Android sends it an unnamed key press before every typed character.
 * @returns {boolean} whether it starts one
 */
export function startChord(view, key, modifiers) {
	const start = getKeyPress(key, modifiers);
	if (!start || !startsChord(start)) return false;
	// Files share a view, so it alone doesn't tell that another one was opened.
	const { activeFile: file } = editorManager;
	started = { view, file, key: start, time: Date.now() };
	return true;
}

/**
 * Runs the shortcut that the last key press started and this one ends.
 * @returns {boolean} whether there was one
 */
export function finishChord(view, key, modifiers) {
	const start = started;
	started = null;
	if (start?.view !== view || start.file !== editorManager.activeFile) {
		return false;
	}
	if (Date.now() - start.time > CHORD_TIMEOUT) return false;
	// A capital letter can be typed with Shift or by automatic capitalization.
	const isCapital = !modifiers && /^[A-Z]$/.test(key);
	const presses = [
		...(isCapital ? [getKeyPress(key, { shiftKey: true })] : []),
		getKeyPress(key, modifiers),
	];
	for (const press of presses) {
		const chord = `${start.key} ${press}`;
		const name = findShortcutCommand((shortcut) => shortcut === chord);
		if (name) return executeCommand(name, view);
	}
	return false;
}

function getKeyPress(key, modifiers) {
	const combo = getQuickToolCombo(key === " " ? "Space" : key, modifiers);
	return canonicalizeKeyBinding(combo);
}
