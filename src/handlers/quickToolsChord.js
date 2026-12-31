import { executeCommand, getCommandKeyBindings } from "cm/commandRegistry";
import { canonicalizeKeyBinding, canStartChord } from "cm/keyBindingUtils";
import { getQuickToolCombo } from "cm/quickToolsModifierKeys";

/** As long as CodeMirror waits for the second key press */
const CHORD_TIMEOUT = 4000;

/** @type {{ view: object, key: string, time: number } | null} */
let started = null;

/**
 * Remembers a key press that starts a shortcut of two. CodeMirror can't do it,
 * as Android sends it an unnamed key press before every typed character.
 * @returns {boolean} whether it starts one
 */
export function startChord(view, key, modifiers) {
	const start = getKeyPress(key, modifiers);
	if (!start || !canStartChord(start)) return false;
	if (!findCommand((shortcut) => shortcut.startsWith(`${start} `)))
		return false;
	started = { view, key: start, time: Date.now() };
	return true;
}

/**
 * Runs the shortcut that the last key press started and this one ends.
 * @returns {boolean} whether there was one
 */
export function finishChord(view, key, modifiers) {
	const start = started;
	started = null;
	if (start?.view !== view || Date.now() - start.time > CHORD_TIMEOUT) {
		return false;
	}
	// A capital letter can be typed with Shift or by automatic capitalization.
	const isCapital = !modifiers && /^[A-Z]$/.test(key);
	const presses = [
		...(isCapital ? [getKeyPress(key, { shiftKey: true })] : []),
		getKeyPress(key, modifiers),
	];
	for (const press of presses) {
		const name = findCommand((chord) => chord === `${start.key} ${press}`);
		if (name) return executeCommand(name, view);
	}
	return false;
}

function getKeyPress(key, modifiers) {
	const combo = getQuickToolCombo(key === " " ? "Space" : key, modifiers);
	return canonicalizeKeyBinding(combo);
}

function findCommand(matches) {
	return getCommandKeyBindings().find(({ shortcuts }) =>
		shortcuts.some(
			({ key, shadowedBy }) =>
				!shadowedBy && matches(canonicalizeKeyBinding(key)),
		),
	)?.name;
}
