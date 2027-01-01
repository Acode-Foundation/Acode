import { getKeyPresses, UNSHIFTED_KEYS } from "cm/keyBindingUtils";

/**
 * @typedef {object} TerminalShortcut
 * @property {string} name
 * @property {boolean} ctrl
 * @property {boolean} shift
 * @property {boolean} alt
 * @property {boolean} meta
 * @property {string} key
 */

/**
 * The shortcut that a key press runs in the terminal, matched like in the editor
 * @param {TerminalShortcut[]} shortcuts
 * @param {KeyboardEvent} event
 * @returns {TerminalShortcut | undefined}
 */
export default function findTerminalShortcut(shortcuts, event) {
	const candidates = shortcuts.filter(
		({ ctrl, alt, meta }) =>
			ctrl === event.ctrlKey && alt === event.altKey && meta === event.metaKey,
	);
	for (const press of getKeyPresses(event)) {
		const shortcut = candidates.find(
			({ key, shift }) => key === press.key && shift === press.shift,
		);
		if (shortcut) return shortcut;
	}
}

/**
 * @param {Record<string, { key?: string | null, editorOnly?: boolean }>} keyBindings
 * @returns {TerminalShortcut[]}
 */
export function parseTerminalShortcuts(keyBindings) {
	return Object.entries(keyBindings)
		.filter(([, { key, editorOnly }]) => key && !editorOnly)
		.flatMap(([name, { key }]) =>
			key
				.split("|")
				// xterm's keyboard callback receives one event at a time, so a chord
				// must not be read as a single malformed shortcut.
				.filter((combo) => !/\s/.test(combo.trim()))
				.map((combo) => ({ name, ...parseCombo(combo) })),
		)
		.filter(({ key }) => key);
}

function parseCombo(combo) {
	const parts = combo.endsWith("-")
		? [...combo.slice(0, -1).split("-").filter(Boolean), "-"]
		: combo.split("-");
	const parsed = {
		ctrl: false,
		shift: false,
		alt: false,
		meta: false,
		key: "",
	};
	for (const part of parts) {
		const name = part.trim().toLowerCase();
		if (name === "ctrl" || name === "shift" || name === "alt") {
			parsed[name] = true;
		} else if (name === "meta" || name === "cmd") {
			parsed.meta = true;
		} else {
			parsed.key = name === "space" ? " " : name;
		}
	}
	// Shift is already part of a symbol such as "?".
	if (UNSHIFTED_KEYS[parsed.key]) parsed.shift = false;
	return parsed;
}
