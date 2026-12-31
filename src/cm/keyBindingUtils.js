const ARROW_KEY_MAP = {
	left: "ArrowLeft",
	right: "ArrowRight",
	up: "ArrowUp",
	down: "ArrowDown",
};

const SPECIAL_KEY_MAP = {
	esc: "Escape",
	escape: "Escape",
	return: "Enter",
	enter: "Enter",
	space: "Space",
	del: "Delete",
	delete: "Delete",
	backspace: "Backspace",
	tab: "Tab",
	home: "Home",
	end: "End",
	pageup: "PageUp",
	pagedown: "PageDown",
	insert: "Insert",
};

const MODIFIER_MAP = {
	mod: "Mod",
	ctrl: "Mod",
	control: "Mod",
	cmd: "Mod",
	command: "Mod",
	meta: "Mod",
	shift: "Shift",
	alt: "Alt",
	option: "Alt",
};

const MODIFIER_ORDER = ["Mod", "Alt", "Shift"];

/**
 * What the symbols typed with Shift are on a US keyboard
 * @type {Record<string, string>}
 */
export const UNSHIFTED_KEYS = {
	"!": "1",
	"@": "2",
	"#": "3",
	$: "4",
	"%": "5",
	"^": "6",
	"&": "7",
	"*": "8",
	"(": "9",
	")": "0",
	_: "-",
	"+": "=",
	"{": "[",
	"}": "]",
	"|": "\\",
	":": ";",
	'"': "'",
	"<": ",",
	">": ".",
	"?": "/",
	"~": "`",
};

/** @type {Record<number, string>} */
const PUNCTUATION_KEY_CODES = {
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

// Conflict checks compare every binding with every other one on each keymap
// rebuild, so cache the parsed form. The app has a few hundred binding strings;
// the cap only stops unbounded growth from repeated registrations of new keys.
const MAX_CANONICAL_KEY_CACHE_SIZE = 1000;
const canonicalKeyCache = new Map();

/** Bound outside the command registry: completion, brackets, snippets, Emmet */
const EDITOR_KEYS = [
	"Escape",
	"Enter",
	"Tab",
	"Shift-Tab",
	"Backspace",
	"Up",
	"Down",
	"PageUp",
	"PageDown",
	"Ctrl-Space",
	"Ctrl-E",
	"Ctrl-W",
	"Alt-I",
	"Alt-`",
].map((key) => canonicalizeKeyBinding(key));

export function toCodeMirrorKey(combo) {
	if (!combo) return null;
	const strokes = String(combo)
		.trim()
		.split(/\s+/)
		.map(toCodeMirrorKeyStroke)
		.filter(Boolean);
	return strokes.length ? strokes.join(" ") : null;
}

export function canonicalizeKeyBinding(combo) {
	if (typeof combo !== "string") {
		return toCodeMirrorKey(combo)?.toLowerCase() || null;
	}
	if (canonicalKeyCache.has(combo)) return canonicalKeyCache.get(combo);
	const canonicalKey = toCodeMirrorKey(combo)?.toLowerCase() || null;
	if (canonicalKeyCache.size >= MAX_CANONICAL_KEY_CACHE_SIZE) {
		canonicalKeyCache.clear();
	}
	canonicalKeyCache.set(combo, canonicalKey);
	return canonicalKey;
}

/**
 * CodeMirror cannot use a key as both a command and a multi-stroke prefix.
 * Chords that merely share a prefix (for example Ctrl-K C and Ctrl-K U) are
 * compatible with each other.
 */
export function keyBindingsConflict(left, right) {
	const leftKey = canonicalizeKeyBinding(left);
	const rightKey = canonicalizeKeyBinding(right);
	if (!leftKey || !rightKey) return false;
	return (
		leftKey === rightKey ||
		leftKey.startsWith(`${rightKey} `) ||
		rightKey.startsWith(`${leftKey} `)
	);
}

/** A chord on a key that the editor binds itself would break every shortcut. */
export function canStartChord(key) {
	return !EDITOR_KEYS.includes(canonicalizeKeyBinding(key));
}

/**
 * What a key types without modifiers on a US keyboard
 * @param {number} keyCode
 * @returns {string | null}
 */
export function getBaseKey(keyCode) {
	if (PUNCTUATION_KEY_CODES[keyCode]) return PUNCTUATION_KEY_CODES[keyCode];
	const isLetterOrDigit =
		(keyCode >= 48 && keyCode <= 57) || (keyCode >= 65 && keyCode <= 90);
	return isLetterOrDigit ? String.fromCharCode(keyCode).toLowerCase() : null;
}

/**
 * The names a key press can have, in the order CodeMirror tries them: Ctrl-? and
 * then Ctrl-Shift-/ on a US keyboard.
 * @param {KeyboardEvent} event
 * @returns {{ key: string, shift: boolean }[]}
 */
export function getKeyPresses({ key: typedKey, keyCode, shiftKey: shift }) {
	const key = typedKey.toLowerCase();
	if (key.length > 1 || key === " ") return [{ key, shift }];

	const isLetter = key !== key.toUpperCase();
	return [
		{ key, shift: shift && isLetter },
		{ key: getBaseKey(keyCode) ?? key, shift },
	];
}

function toCodeMirrorKeyStroke(stroke, index) {
	const normalizedStroke = normalizeLegacyModifierSeparators(stroke);
	const parts = normalizedStroke.endsWith("-")
		? [...normalizedStroke.slice(0, -1).split("-").filter(Boolean), "-"]
		: normalizedStroke
				.split("-")
				.map((part) => part.trim())
				.filter(Boolean);
	const modifiers = new Set();
	let key = null;

	parts.forEach((part) => {
		const lower = part.toLowerCase();
		if (MODIFIER_MAP[lower]) {
			modifiers.add(MODIFIER_MAP[lower]);
			return;
		}

		if (ARROW_KEY_MAP[lower]) {
			key = ARROW_KEY_MAP[lower];
			return;
		}

		if (SPECIAL_KEY_MAP[lower]) {
			key = SPECIAL_KEY_MAP[lower];
			return;
		}

		if (part.length === 1 && /[a-z]/i.test(part)) {
			key = part.toLowerCase();
			return;
		}

		key = part;
	});

	if (!key) return null;
	// With Ctrl or Alt, CodeMirror matches a symbol like "?" without its Shift.
	if (modifiers.size > 1 && UNSHIFTED_KEYS[key]) modifiers.delete("Shift");
	const orderedModifiers = MODIFIER_ORDER.filter((modifier) =>
		modifiers.has(modifier),
	);
	// CodeMirror matches a letter typed with only Shift in its uppercase form.
	// Only after a first key, or typing a capital letter would run a command.
	if (index && orderedModifiers.join() === "Shift" && /^[a-z]$/.test(key)) {
		key = key.toUpperCase();
	}
	return orderedModifiers.length ? `${orderedModifiers.join("-")}-${key}` : key;
}

function normalizeLegacyModifierSeparators(stroke) {
	return stroke.replace(/\+(?!$)/g, "-");
}
