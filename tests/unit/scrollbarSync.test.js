// @vitest-environment happy-dom
import { syncScrollbarValue } from "components/scrollbar";
import { expect, it } from "vitest";

function createScrollbar(value) {
	const scrollbar = { writes: 0 };
	Object.defineProperty(scrollbar, "value", {
		get: () => value,
		set: (next) => {
			scrollbar.writes++;
			value = next;
		},
	});
	return scrollbar;
}

it("moves a stale thumb to a restored scroll position", () => {
	const scrollbar = createScrollbar(0);
	const maxScrollPosition = 19807;

	syncScrollbarValue(scrollbar, 6000, maxScrollPosition);

	expect(scrollbar.value).toBeCloseTo(6000 / maxScrollPosition);
	expect(scrollbar.writes).toBe(1);
});

it("does not rewrite a thumb that is already in place", () => {
	const scrollbar = createScrollbar(0);

	syncScrollbarValue(scrollbar, 6000, 19807);
	syncScrollbarValue(scrollbar, 6000, 19807);

	expect(scrollbar.writes).toBe(1);
});

it("follows the document height when the scroll position stays", () => {
	const scrollbar = createScrollbar(0);

	syncScrollbarValue(scrollbar, 6000, 19807);
	syncScrollbarValue(scrollbar, 6000, 24000);

	expect(scrollbar.value).toBeCloseTo(6000 / 24000);
});

it("clamps the value and resets it when scrolling is unavailable", () => {
	const scrollbar = createScrollbar(0.4);

	syncScrollbarValue(scrollbar, 150, 100);
	expect(scrollbar.value).toBe(1);
	syncScrollbarValue(scrollbar, 0, 0);
	expect(scrollbar.value).toBe(0);
});
