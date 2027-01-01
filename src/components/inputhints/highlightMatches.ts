import { matchWord, splitWords } from "utils/fuzzyMatch";

/** Marks what the query matches in the `data-highlight` elements of a hint. */
export default function highlightMatches(
	$hint: HTMLElement,
	query: string,
): void {
	const $fields = [...$hint.querySelectorAll("[data-highlight]")];
	const texts = $fields.map(($field) => $field.textContent ?? "");
	const matched = texts.map(() => new Set<number>());

	for (const word of splitWords(query)) {
		const match = matchWord(word, texts);
		for (const position of match?.positions ?? []) {
			matched[match?.field ?? 0].add(position);
		}
	}
	for (const [index, $field] of $fields.entries()) {
		if (matched[index].size) markText($field, texts[index], matched[index]);
	}
}

function markText($field: Element, text: string, matched: Set<number>): void {
	$field.textContent = "";
	let start = 0;
	while (start < text.length) {
		const isMatched = matched.has(start);
		let end = start + 1;
		while (end < text.length && matched.has(end) === isMatched) end++;

		const part = text.slice(start, end);
		if (isMatched) {
			const $mark = document.createElement("mark");
			$mark.textContent = part;
			$field.append($mark);
		} else {
			$field.append(part);
		}
		start = end;
	}
}
