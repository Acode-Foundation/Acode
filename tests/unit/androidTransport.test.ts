import { afterEach, beforeEach, expect, it, vi } from "vitest";
import setup from "../../src/platforms/android";

const android = {
	exec: vi.fn(),
	callback: vi.fn(),
	hasMemoryFor: vi.fn(),
};

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubGlobal("window", { Android: android });
	vi.stubGlobal("document", { querySelector: () => ({ content: "token" }) });
});
afterEach(() => vi.unstubAllGlobals());

function write(text: string) {
	const failure = vi.fn();
	setup().exec(null, failure, "SDcard", "write", [text]);
	return failure;
}

it("sends ordinary calls without checking memory", () => {
	const failure = write("text");
	expect(android.exec).toHaveBeenCalledExactlyOnceWith(
		"token",
		"SDcard",
		"write",
		'["text"]',
		1,
	);
	expect(android.hasMemoryFor).not.toHaveBeenCalled();
	expect(failure).not.toHaveBeenCalled();
});

it("fails a large call instead of sending it when memory is short", () => {
	android.hasMemoryFor.mockReturnValue(false);
	const failure = write("a".repeat(8_000_000));
	expect(android.exec).not.toHaveBeenCalled();
	expect(failure).toHaveBeenCalledExactlyOnceWith(
		"OutOfMemoryError: SDcard.write is too large",
	);
});

it("counts two bytes per character for text outside Latin-1", () => {
	android.hasMemoryFor.mockReturnValue(true);
	write("a".repeat(8_000_000));
	write("字".repeat(8_000_000));
	const [[latin], [wide]] = android.hasMemoryFor.mock.calls;
	expect(wide).toBe(latin * 2);
	expect(android.exec).toHaveBeenCalledTimes(2);
});
