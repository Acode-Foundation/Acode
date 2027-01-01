import { getCommandKeyBindings } from "cm/commandRegistry";
import {
	canonicalizeKeyBinding,
	canStartChord,
	getKeyPresses,
} from "cm/keyBindingUtils";
import platform from "lib/platform";

/** As long as CodeMirror waits for the second key press */
export const CHORD_TIMEOUT = 4000;

/**
 * Whether a key press is the first of a shortcut of two
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
export function isChordStart(event) {
	const { ctrlKey, metaKey, altKey } = event;
	const [isMod, isOther] = platform.isIOS
		? [metaKey, ctrlKey]
		: [ctrlKey, metaKey];
	if (isOther) return false;
	return getKeyPresses(event).some(({ key, shift }) => {
		const parts = [isMod && "Ctrl", altKey && "Alt", shift && "Shift"];
		const name = key === " " ? "Space" : key;
		const start = canonicalizeKeyBinding(
			[...parts.filter(Boolean), name].join("-"),
		);
		return startsChord(start);
	});
}

/** @param {string} key The canonical key press */
export function startsChord(key) {
	if (!canStartChord(key)) return false;
	return Boolean(
		findShortcutCommand((shortcut) => shortcut.startsWith(`${key} `)),
	);
}

/**
 * The command with a shortcut in use that matches
 * @param {(shortcut: string) => boolean} matches Gets the canonical shortcut
 * @returns {string | undefined}
 */
export function findShortcutCommand(matches) {
	return getCommandKeyBindings().find(({ shortcuts }) =>
		shortcuts.some(
			({ key, shadowedBy }) =>
				!shadowedBy && matches(canonicalizeKeyBinding(key)),
		),
	)?.name;
}
