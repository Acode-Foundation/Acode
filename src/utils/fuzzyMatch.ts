const CHARACTER_SCORE = 16;
const RUN_BONUS = 12;
const BROKEN_RUN_BONUS = 8;
const WORD_START_BONUS = 10;
const TEXT_START_BONUS = 6;
const WORD_END_BONUS = 8;
const EARLIER_FIELD_BONUS = 20;
const WORD_JUMP_PENALTY = 3;
const GAP_PENALTY = 3;
/** Limits on skipped characters, so long texts don't match by accident. */
const MAX_GAP = 3;
const MAX_WORD_JUMP = 20;

interface TextMatch {
	score: number;
	/** Indexes of the matched characters */
	positions: number[];
}

interface FieldMatch extends TextMatch {
	/** Index of the field that matches best */
	field: number;
}

/**
 * Lists the items that match every word of the query, best first. Items that
 * match equally well keep their order.
 * @param getFields Texts of an item to match, the most important one first
 */
export default function rankMatches<Item>(
	query: string,
	items: Item[],
	getFields: (item: Item) => string[],
): Item[] {
	const words = splitWords(query);
	if (!words.length) return items;

	const ranked: { item: Item; index: number; score: number }[] = [];
	for (const [index, item] of items.entries()) {
		const score = getScore(words, getFields(item));
		if (score !== null) ranked.push({ item, index, score });
	}
	return ranked
		.sort((a, b) => b.score - a.score || a.index - b.index)
		.map(({ item }) => item);
}

export function splitWords(query: string): string[] {
	return query.split(/\s+/).filter(Boolean);
}

/** Finds the field that matches the word best. */
export function matchWord(word: string, fields: string[]): FieldMatch | null {
	let best: FieldMatch | null = null;
	for (const [field, text] of fields.entries()) {
		const match = matchText(lowerCase(word), text);
		if (!match) continue;
		const score =
			match.score + (fields.length - 1 - field) * EARLIER_FIELD_BONUS;
		if (!best || score > best.score) best = { ...match, score, field };
	}
	return best;
}

function getScore(words: string[], fields: string[]): number | null {
	let score = 0;
	for (const word of words) {
		const match = matchWord(word, fields);
		if (!match) return null;
		score += match.score;
	}
	return score;
}

function matchText(word: string, text: string): TextMatch | null {
	const lowerText = lowerCase(text);
	return (
		matchSubstring(word, text, lowerText) || matchSpread(word, text, lowerText)
	);
}

function matchSubstring(
	word: string,
	text: string,
	lowerText: string,
): TextMatch | null {
	let bestScore = 0;
	let bestStart = -1;
	let start = lowerText.indexOf(word);
	while (start !== -1) {
		let score = word.length * CHARACTER_SCORE + (word.length - 1) * RUN_BONUS;
		if (isWordStart(text, start)) score += WORD_START_BONUS;
		if (start === 0) score += TEXT_START_BONUS;
		if (isWordEnd(text, start + word.length)) score += WORD_END_BONUS;
		if (score > bestScore) {
			bestScore = score;
			bestStart = start;
		}
		start = lowerText.indexOf(word, start + 1);
	}
	if (bestStart === -1) return null;
	return {
		score: bestScore,
		positions: word.split("").map((_, index) => bestStart + index),
	};
}

/**
 * Matches characters that are in order but apart, such as "fi" in "FileIndex".
 * The match starts at a word, then skips a few characters or to another word.
 */
function matchSpread(
	word: string,
	text: string,
	lowerText: string,
): TextMatch | null {
	if (hasSurrogate(word) || !isSubsequence(word, lowerText)) return null;

	const origins: number[][] = [];
	let scores = lowerText
		.split("")
		.map((character, index) =>
			character === word[0] && isWordStart(text, index)
				? CHARACTER_SCORE + WORD_START_BONUS
				: Number.NEGATIVE_INFINITY,
		);

	for (let wordIndex = 1; wordIndex < word.length; wordIndex++) {
		const previous = scores;
		const origin: number[] = [];
		scores = new Array(text.length).fill(Number.NEGATIVE_INFINITY);

		for (let index = 1; index < text.length; index++) {
			if (lowerText[index] !== word[wordIndex]) continue;

			const consider = (from: number, bonus: number) => {
				const score = previous[from] + CHARACTER_SCORE + bonus;
				if (score <= scores[index]) return;
				scores[index] = score;
				origin[index] = from;
			};
			consider(index - 1, BROKEN_RUN_BONUS);
			for (let gap = 1; gap <= MAX_GAP && gap < index; gap++) {
				consider(index - 1 - gap, -gap * GAP_PENALTY);
			}
			if (!isWordStart(text, index)) continue;
			for (let jump = 1; jump <= MAX_WORD_JUMP && jump <= index; jump++) {
				consider(index - jump, WORD_START_BONUS - WORD_JUMP_PENALTY);
			}
		}
		origins.push(origin);
	}

	const score = Math.max(...scores);
	if (score === Number.NEGATIVE_INFINITY) return null;
	const positions = [scores.indexOf(score)];
	for (const origin of origins.reverse()) {
		positions.unshift(origin[positions[0]]);
	}
	return { score, positions };
}

/** Whether the text has characters, such as emoji, that take two indexes. */
function hasSurrogate(text: string): boolean {
	return /[\uD800-\uDFFF]/.test(text);
}

function isSubsequence(word: string, text: string): boolean {
	let index = -1;
	for (const character of word) {
		index = text.indexOf(character, index + 1);
		if (index === -1) return false;
	}
	return true;
}

function isWordStart(text: string, index: number): boolean {
	if (!isWordCharacter(text[index])) return false;
	if (index === 0 || !isWordCharacter(text[index - 1])) return true;
	return isUpperCase(text[index]) && !isUpperCase(text[index - 1]);
}

function isWordEnd(text: string, index: number): boolean {
	return index === text.length || !isWordCharacter(text[index]);
}

function isWordCharacter(character: string): boolean {
	return /[\p{L}\p{N}]/u.test(character);
}

function isUpperCase(character: string): boolean {
	return character !== character.toLowerCase();
}

/** Keeps the length, so the positions also fit the original text. */
function lowerCase(text: string): string {
	const lowerText = text.toLowerCase();
	if (lowerText.length === text.length) return lowerText;
	return Array.from(text, (character) =>
		character.toLowerCase().slice(0, character.length),
	).join("");
}
