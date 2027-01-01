import background from "lib/background";
import previewBackground from "lib/previewBackground";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const MINUTE = 60 * 1000;
const enabled = new Set();

vi.hoisted(() => {
	globalThis.document = new EventTarget();
});

vi.mock("lib/background", () => ({
	default: {
		enable: vi.fn(async (source) => void enabled.add(source)),
		disable: vi.fn(async (source) => void enabled.delete(source)),
		isEnabled: (source) => enabled.has(source),
	},
}));

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	enabled.clear();
});

afterEach(() => {
	previewBackground.stop();
	vi.useRealTimers();
});

test("an external preview runs until ten minutes pass without a request", async () => {
	await previewBackground.start(8158, "index.html");
	expect(background.enable).toHaveBeenCalledWith("preview", {
		title: "127.0.0.1:8158",
		summary: "index.html",
	});
	vi.advanceTimersByTime(9 * MINUTE);
	previewBackground.recordRequest();
	vi.advanceTimersByTime(9 * MINUTE);
	expect(enabled.has("preview")).toBe(true);
	vi.advanceTimersByTime(MINUTE);
	expect(enabled.has("preview")).toBe(false);
});

test("requests stop extending it an hour after the user left Acode", async () => {
	await previewBackground.start(8158, "index.html");
	document.dispatchEvent(new Event("appbackground"));
	pollFor(59);
	document.dispatchEvent(new Event("appforeground"));
	document.dispatchEvent(new Event("appbackground"));
	pollFor(59);
	expect(enabled.has("preview")).toBe(true);
	pollFor(11);
	expect(enabled.has("preview")).toBe(false);
	document.dispatchEvent(new Event("appforeground"));
});

test("a page that keeps polling cannot turn it back on after Exit", async () => {
	await previewBackground.start(8158, "index.html");
	enabled.clear();
	previewBackground.recordRequest();
	expect(enabled.has("preview")).toBe(false);
	expect(background.enable).toHaveBeenCalledOnce();
});

test("a refusal does not stop the browser from opening", async () => {
	const report = vi.spyOn(console, "error").mockImplementation(() => {});
	background.enable.mockRejectedValueOnce(new Error("refused"));
	await expect(
		previewBackground.start(8158, "index.html"),
	).resolves.toBeUndefined();
	expect(report).toHaveBeenCalledOnce();
	report.mockRestore();
});

function pollFor(minutes) {
	for (let minute = 0; minute < minutes; minute++) {
		vi.advanceTimersByTime(MINUTE);
		previewBackground.recordRequest();
	}
}
