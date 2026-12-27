// @vitest-environment happy-dom
import searchHistory from "lib/searchHistory";
import { beforeEach, describe, expect, it } from "vitest";

describe("find bar history", () => {
	beforeEach(() => {
		searchHistory.clearHistory();
		searchHistory.resetAllNavigation();
		for (const item of ["oldest", "middle", "newest"]) {
			searchHistory.addToHistory(item);
		}
	});

	it.each([
		["search", "navigateSearchUp", "navigateSearchDown"],
		["replace", "navigateReplaceUp", "navigateReplaceDown"],
	])("recalls the newest %s first and returns to the draft", (_, up, down) => {
		const press = (method) => searchHistory[method]("draft");

		expect([press(up), press(up), press(up), press(up)]).toEqual([
			"newest",
			"middle",
			"oldest",
			"oldest",
		]);
		expect([press(down), press(down), press(down)]).toEqual([
			"middle",
			"newest",
			"draft",
		]);
	});
});
