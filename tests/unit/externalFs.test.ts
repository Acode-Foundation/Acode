import { beforeEach, expect, it, vi } from "vitest";

vi.mock("dialogs/loader", () => ({ default: {} }));
vi.mock("utils/encodings", () => ({}));
vi.mock("utils/helpers", () => ({
	default: {
		parseJSON: (value: string | null) => (value ? JSON.parse(value) : null),
		defineDeprecatedProperty: vi.fn(),
	},
}));
vi.mock("utils/Url", () => ({ default: {} }));
vi.mock("../../src/fileSystem/readInternalUrl", () => ({ default: vi.fn() }));

const { default: externalFs } = await import("../../src/fileSystem/externalFs");

const FILE = "content://provider/tree/root::root/notes.txt";
const sdcard = { exists: vi.fn(), stats: vi.fn(), formatUri: vi.fn() };

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubGlobal("sdcard", sdcard);
	vi.stubGlobal("localStorage", { getItem: () => null });
});

it.each([
	["TRUE", true],
	["FALSE", false],
])("checks existence without reading the stats (%s)", async (reply, expected) => {
	sdcard.exists.mockImplementation((uri, success) => success(reply));
	await expect(externalFs.createFs(FILE).exists()).resolves.toBe(expected);
	expect(sdcard.exists.mock.calls[0][0]).toBe(FILE);
	expect(sdcard.stats).not.toHaveBeenCalled();
});

it("reports a file that cannot be checked as missing", async () => {
	sdcard.exists.mockImplementation((uri, success, failure) => failure("no"));
	await expect(externalFs.createFs(FILE).exists()).resolves.toBe(false);
});

it("reads the stats with a single native call", async () => {
	const stats = { name: "notes.txt" };
	sdcard.stats.mockImplementation((uri, success) => success(stats));
	await expect(externalFs.createFs(FILE).stat()).resolves.toBe(stats);
	expect(sdcard.stats.mock.calls[0][0]).toBe(FILE);
	expect(sdcard.formatUri).not.toHaveBeenCalled();
});
