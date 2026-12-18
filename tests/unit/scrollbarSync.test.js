// @vitest-environment happy-dom
import { syncScrollbarValue } from "components/scrollbar";
import { expect, it } from "vitest";

it("updates a stale scrollbar when the scroll position is already cached", () => {
	const scrollbar = { value: 0 };
	const maxScrollPosition = 19807;

	const lastScrollPosition = syncScrollbarValue(
		scrollbar,
		6000,
		maxScrollPosition,
		6000,
	);

	expect(scrollbar.value).toBeCloseTo(6000 / maxScrollPosition);
	expect(lastScrollPosition).toBe(6000);
});

it("clamps the scrollbar value and resets it when scrolling is unavailable", () => {
	const scrollbar = { value: 0.4 };

	expect(syncScrollbarValue(scrollbar, 150, 100, 0)).toBe(150);
	expect(scrollbar.value).toBe(1);
	expect(syncScrollbarValue(scrollbar, 0, 0, 150)).toBe(0);
	expect(scrollbar.value).toBe(0);
});
