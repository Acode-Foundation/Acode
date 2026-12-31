import platform from "lib/platform";
import { type Stroke, UNSHIFTED_KEYS } from "./shortcuts";

const PUNCTUATION_KEY_CODES: Record<number, string> = {
	186: ";",
	187: "=",
	188: ",",
	189: "-",
	190: ".",
	191: "/",
	192: "`",
	219: "[",
	220: "\\",
	221: "]",
	222: "'",
};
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
	if (shift && UNSHIFTED_KEYS[key]) {
		// Other layouts put these on different keys, so they are saved as typed.
		if (UNSHIFTED_KEYS[key] === baseKey || key === "|") {
			return { ctrl, alt, shift, key: UNSHIFTED_KEYS[key] };
		}
		return { ctrl, alt, shift: false, key };
	}
	return { ctrl, alt, shift, key };
}

/** The key to save for a character typed on a touch keyboard. */
export function readTypedKey(text: string): Partial<Stroke> | null {
	const character = Array.from(text).pop();
	if (!character) return null;
	if (character === " ") return { key: "Space" };
	if (character === "|") return getSafeKey(character);
	return { key: character.toLowerCase() };
}

function getBaseKey(keyCode: number): string | null {
	if (PUNCTUATION_KEY_CODES[keyCode]) return PUNCTUATION_KEY_CODES[keyCode];
	const isLetterOrDigit =
		(keyCode >= 48 && keyCode <= 57) || (keyCode >= 65 && keyCode <= 90);
	return isLetterOrDigit ? String.fromCharCode(keyCode).toLowerCase() : null;
}

/** "|" separates shortcuts in the key bindings file. */
function getSafeKey(key: string): Pick<Stroke, "key" | "shift"> {
	return key === "|" ? { key: "\\", shift: true } : { key, shift: false };
}
