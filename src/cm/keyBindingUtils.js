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
	meta: "Mod",
	shift: "Shift",
	alt: "Alt",
	option: "Alt",
};

const MODIFIER_ORDER = ["Mod", "Alt", "Shift"];

export function toCodeMirrorKey(combo) {
	if (!combo) return null;
	const strokes = String(combo)
		.trim()
		.split(/\s+/)
		.map(toCodeMirrorKeyStroke)
		.filter(Boolean);
	return strokes.length ? strokes.join(" ") : null;
}

// Conflict checks compare every binding with every other one on each keymap
// rebuild, so cache the parsed form. The app has a few hundred binding strings;
// the cap only stops unbounded growth from repeated registrations of new keys.
const MAX_CANONICAL_KEY_CACHE_SIZE = 1000;
const canonicalKeyCache = new Map();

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

function toCodeMirrorKeyStroke(stroke) {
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
	const orderedModifiers = MODIFIER_ORDER.filter((modifier) =>
		modifiers.has(modifier),
	);
	// CodeMirror matches a letter typed with only Shift in its uppercase form.
	if (orderedModifiers.join() === "Shift" && /^[a-z]$/.test(key)) {
		key = key.toUpperCase();
	}
	return orderedModifiers.length ? `${orderedModifiers.join("-")}-${key}` : key;
}

function normalizeLegacyModifierSeparators(stroke) {
	return stroke.replace(/\+(?!$)/g, "-");
}
