import { expect, test } from "vitest";
import formatDownloadProgress from "../../src/lib/downloadProgress.js";

test("falls back to the received size when the total is unknown", () => {
	for (const total of [0, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
		expect(formatDownloadProgress(2.5 * 1024 * 1024, total)).toBe("2.5 MB");
	}
	expect(formatDownloadProgress(0, 0)).toBe("");
});

test("shows whole percentages and 100% only once it is complete", () => {
	expect(formatDownloadProgress(0, 100)).toBe("0%");
	expect(formatDownloadProgress(1, 3)).toBe("33%");
	expect(formatDownloadProgress(999, 1000)).toBe("99%");
	expect(formatDownloadProgress(100, 100)).toBe("100%");
});

test("clamps the percentage to 100", () => {
	expect(formatDownloadProgress(150, 100)).toBe("100%");
});
