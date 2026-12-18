// @vitest-environment happy-dom

import { createSearchResultView } from "sidebarApps/searchInFiles/cmResultView";
import { describe, expect, it, vi } from "vitest";

vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("utils/helpers", () => ({
	default: { getIconForFile: (name) => `icon-${name}` },
}));

function renderHighlightedMatches(docText, regex) {
	const container = document.createElement("div");
	document.body.append(container);
	const resultView = createSearchResultView(container, {
		getFileInfo: () => ({ name: "test.js", count: 1 }),
		getWords: () => [],
		getRegex: () => regex,
	});
	try {
		resultView.setValue(docText);
		return [...container.querySelectorAll(".cm-match")].map(
			(el) => el.textContent,
		);
	} finally {
		resultView.view.destroy();
		container.remove();
	}
}

describe("search in files result highlighting", () => {
	it("highlights regex matches that span newlines rendered with ⏎", () => {
		const text = "test.js\n\t1: const a ⏎ const b";
		expect(renderHighlightedMatches(text, /a\n/g)).toEqual(["a ⏎ "]);
		expect(renderHighlightedMatches(text, /a\r?\nconst/g)).toEqual([
			"a ⏎ const",
		]);
		expect(renderHighlightedMatches(text, /a[\r\n]+const/g)).toEqual([
			"a ⏎ const",
		]);
		expect(renderHighlightedMatches(text, /a\s+const/g)).toEqual(["a ⏎ const"]);
	});

	it("keeps escaped backslash-n matching literal \\n instead of ⏎", () => {
		const text = 'test.js\n\t1: const s = "a\\n"';
		expect(renderHighlightedMatches(text, /a\\n/g)).toEqual(["a\\n"]);
	});
});
