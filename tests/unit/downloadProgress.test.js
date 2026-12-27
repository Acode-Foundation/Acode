import { expect, test } from "vitest";
import formatDownloadProgress from "../../src/lib/downloadProgress.js";

test("falls back to the received size when the total is unknown", () => {
	for (const total of [0, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
		expect(formatDownloadProgress(2.5 * 1024 * 1024, total, "Loading")).toBe(
			"Loading 2.5 MB",
		);
	}
	expect(formatDownloadProgress(0, 0, "Loading")).toBe("Loading");
});

test("formats the percentage when the total is known", () => {
	expect(formatDownloadProgress(50, 100, "Loading")).toBe("Loading 50.00%");
	expect(formatDownloadProgress(1, 3, "Loading")).toBe("Loading 33.33%");
});

test("clamps the percentage to 100", () => {
	expect(formatDownloadProgress(150, 100, "Loading")).toBe("Loading 100.00%");
});

test("uses the global loading label by default", () => {
	globalThis.strings = { loading: "Chargement" };
	expect(formatDownloadProgress(1, 2)).toBe("Chargement 50.00%");
	delete globalThis.strings;
});
