const MAX_PATTERNS = 30;
const MAX_PATTERN_LENGTH = 2000;
// Searches run while typing, so a shorter stop is only a pause between keys.
const SETTLE_TIME = 2000;

/**
 * @typedef {object} Pattern
 * @property {string} value
 * @property {boolean} [caseSensitive]
 * @property {boolean} [wholeWord]
 * @property {boolean} [regExp]
 */

/**
 * Recently used patterns, newest first, kept in localStorage.
 */
export default class PatternHistory {
	#storageKey;
	/**@type {Pattern[]} */
	#patterns;
	/**@type {Pattern | null} */
	#held = null;
	#heldSince = 0;

	/**
	 * @param {string} storageKey
	 */
	constructor(storageKey) {
		this.#storageKey = storageKey;
		this.#patterns = loadPatterns(storageKey);
	}

	/**
	 * Move a pattern to the top. The same text with other options is a separate
	 * pattern, so trying a regex as plain text doesn't lose the regex.
	 * @param {Pattern} pattern
	 */
	add(pattern) {
		const { value } = pattern;
		this.#held = null;
		if (!value.trim() || value.length > MAX_PATTERN_LENGTH) return;
		this.#save([pattern, ...this.recent(pattern)].slice(0, MAX_PATTERNS));
	}

	/**
	 * Keep a pattern that found something, to save once it is replaced.
	 * @param {Pattern} pattern
	 */
	hold(pattern) {
		if (this.#held && isSame(this.#held, pattern)) return;
		this.#held = pattern;
		this.#heldSince = Date.now();
	}

	/**
	 * Save the held pattern unless the new text only continues it. A pattern
	 * changed before it settled is dropped.
	 * @param {string} value The text now in the input
	 */
	release(value) {
		const held = this.#held;
		if (!held || value === held.value) return;
		if (Date.now() - this.#heldSince < SETTLE_TIME) {
			this.#held = null;
		} else if (!value.includes(held.value)) {
			this.add(held);
		}
	}

	/**
	 * @param {Pattern} pattern
	 */
	remove(pattern) {
		this.#save(this.recent(pattern));
	}

	clear() {
		this.#held = null;
		this.#save([]);
	}

	/**
	 * Every pattern except the current one.
	 * @param {Pattern} current
	 */
	recent(current) {
		return this.#patterns.filter((pattern) => !isSame(pattern, current));
	}

	/**
	 * Patterns containing the current text, the ones starting with it first.
	 * @param {Pattern} current
	 */
	match(current) {
		const needle = current.value.toLowerCase();
		const startsWith = [];
		const contains = [];
		for (const pattern of this.recent(current)) {
			const index = pattern.value.toLowerCase().indexOf(needle);
			if (index === 0) startsWith.push(pattern);
			else if (index > 0) contains.push(pattern);
		}
		return [...startsWith, ...contains];
	}

	#save(patterns) {
		this.#patterns = patterns;
		try {
			localStorage.setItem(this.#storageKey, JSON.stringify(patterns));
		} catch (error) {
			console.error("Failed to save search patterns.", error);
		}
	}
}

function isSame(first, second) {
	return (
		first.value === second.value &&
		!first.caseSensitive === !second.caseSensitive &&
		!first.wholeWord === !second.wholeWord &&
		!first.regExp === !second.regExp
	);
}

function loadPatterns(storageKey) {
	try {
		const patterns = JSON.parse(localStorage.getItem(storageKey));
		if (!Array.isArray(patterns)) return [];
		return patterns.filter((pattern) => typeof pattern?.value === "string");
	} catch (error) {
		console.error("Failed to load search patterns.", error);
		return [];
	}
}
