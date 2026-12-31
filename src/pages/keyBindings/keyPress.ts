import { getBaseKey, UNSHIFTED_KEYS } from "cm/keyBindingUtils";
import platform from "lib/platform";
import type { Stroke } from "./shortcuts";

const IGNORED_KEYS = new Set([
	"Alt",
	"AltGraph",
	"CapsLock",
	"Control",
	"Dead",
	"Fn",
	"Meta",
	"NumLock",
	"Process",
	"ScrollLock",
	"Shift",
	"Unidentified",
]);

/**
 * The key press to save for a keyboard event, named the way CodeMirror matches
 * it later. It is null for a key that can't be saved.
 */
export function readStroke(event: KeyboardEvent): Stroke | null {
	const { key, keyCode, altKey: alt, shiftKey: shift } = event;
	if (!key || IGNORED_KEYS.has(key)) return null;
	const ctrl = event.ctrlKey || (platform.isIOS && event.metaKey);
	if (key === " ") return { ctrl, alt, shift, key: "Space" };
	if (!key.trim()) return null;
	if (Array.from(key).length > 1) return { ctrl, alt, shift, key };

	const baseKey = getBaseKey(keyCode);
	if (/^[a-z]$/i.test(key)) {
		return { ctrl, alt, shift, key: key.toLowerCase() };
	}
	// Without Ctrl or Alt a key is matched only by the character it types. So is
	// Option on Apple keyboards, where it types another character.
	if (!ctrl && (!alt || platform.isIOS)) {
		return { ctrl, alt, ...getSafeKey(key) };
	}
	if (baseKey && (alt || key.charCodeAt(0) > 127)) {
		return { ctrl, alt, shift, key: baseKey };
	}
	if (key === "|" || (shift && UNSHIFTED_KEYS[key] === baseKey)) {
		return baseKey ? { ctrl, alt, shift, key: baseKey } : null;
	}
	// Shift is part of the symbol, except with Cmd on Apple keyboards.
	const isCommand = platform.isIOS && event.metaKey && !event.ctrlKey;
	return { ctrl, alt, shift: shift && isCommand, key };
}

/** The key to save for a character typed on a touch keyboard. */
export function readTypedKey(text: string): Partial<Stroke> | null {
	const character = Array.from(text).pop();
	if (!character) return null;
	if (character === " ") return { key: "Space" };
	if (!character.trim()) return null;
	if (character === "|") return getSafeKey(character);
	return { key: character.toLowerCase() };
}

/** "|" separates shortcuts in the key bindings file. */
function getSafeKey(key: string): Pick<Stroke, "key" | "shift"> {
	return key === "|" ? { key: "\\", shift: true } : { key, shift: false };
}
