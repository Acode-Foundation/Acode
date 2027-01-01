import { afterEach, beforeEach, expect, it, vi } from "vitest";

const LOG_FILE = "file:///data/Acode.log";
const files = new Map<string, Uint8Array>();
const readFile = vi.fn(async (url: string) => ({
	data: files.get(url)!.slice().buffer,
}));

vi.mock("lib/config", () => ({ default: { LOG_FILE_NAME: "Acode.log" } }));
vi.mock("utils/Url", () => ({
	default: { join: (...parts: string[]) => parts.join("/") },
}));
vi.mock("fileSystem/internalFs", () => ({
	default: {
		exists: async (url: string) => files.has(url),
		readFile,
		async writeFile(url: string, data: string | ArrayBuffer) {
			files.set(url, toBytes(data));
		},
		async appendFile(url: string, data: string) {
			const previous = files.get(url)!;
			await Promise.resolve();
			const added = toBytes(data);
			const next = new Uint8Array(previous.length + added.length);
			next.set(previous);
			next.set(added, previous.length);
			files.set(url, next);
			return next.length;
		},
	},
}));

const { default: Logger } = await import("lib/logger");

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("DATA_STORAGE", "file:///data");
	vi.stubGlobal("document", new EventTarget());
	files.clear();
	readFile.mockClear();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("keeps every entry logged in the same millisecond", async () => {
	const logger = new Logger();
	logger.log("error", "Failed to load plugins!");
	logger.log("error", new Error("boom"));
	await logger.flushLogs();

	expect(logText()).toContain("[ERROR] Failed to load plugins!\n");
	expect(logText()).toContain("[ERROR] Error: boom");
});

it("drops the oldest entries when the buffer is full", async () => {
	const logger = new Logger(2);
	for (const message of ["one", "two", "three"]) logger.log("info", message);
	await logger.flushLogs();

	expect(loggedMessages()).toEqual(["two", "three"]);
});

it("appends overlapping flushes in order without reading the log", async () => {
	const logger = new Logger();
	for (const message of ["one", "two", "three"]) {
		logger.log("info", message);
		void logger.flushLogs();
	}
	await logger.flushLogs();

	expect(loggedMessages()).toEqual(["one", "two", "three"]);
	expect(readFile).not.toHaveBeenCalled();
});

it("trims a full log once to its newest whole lines", async () => {
	const maxFileSize = 2000;
	files.set(LOG_FILE, toBytes("é old line\n".repeat(200)));
	const logger = new Logger(1000, "info", 30000, maxFileSize);
	logger.log("info", "first");
	await logger.flushLogs();

	expect(files.get(LOG_FILE)!.length).toBeLessThanOrEqual(maxFileSize / 2);
	expect(logText().startsWith("é old line\n")).toBe(true);
	expect(loggedMessages().at(-1)).toBe("first");

	logger.log("info", "second");
	await logger.flushLogs();
	expect(loggedMessages().at(-1)).toBe("second");
	expect(readFile).toHaveBeenCalledOnce();
});

function logText() {
	return new TextDecoder().decode(files.get(LOG_FILE));
}

function loggedMessages() {
	return [...logText().matchAll(/\[INFO\] (.*)/g)].map(
		([, message]) => message,
	);
}

function toBytes(data: string | ArrayBuffer) {
	return typeof data === "string"
		? new TextEncoder().encode(data)
		: new Uint8Array(data);
}
