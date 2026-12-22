import { beforeEach, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({
	exists: vi.fn(),
	readFile: vi.fn(),
	createFile: vi.fn(),
}));
vi.mock("fileSystem", () => ({ default: () => fs }));
vi.mock("dialogs/loader", () => ({
	default: { create: vi.fn(), destroy: vi.fn() },
}));

import loader from "dialogs/loader";
import downloadEruda from "lib/downloadEruda";

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal("DATA_STORAGE", "file:///data");
	vi.stubGlobal("strings", { "downloading file": "Downloading {file}" });
});

it("stores Eruda when it is missing and keeps an existing copy", async () => {
	fs.exists.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
	fs.readFile.mockResolvedValue("script");

	await downloadEruda();
	await downloadEruda();

	expect(fs.createFile).toHaveBeenCalledExactlyOnceWith("eruda.js", "script");
});

it("closes the loader and reports a failed download", async () => {
	fs.exists.mockResolvedValue(false);
	fs.readFile.mockRejectedValue(new Error("offline"));

	await expect(downloadEruda()).rejects.toThrow("offline");
	expect(loader.destroy).toHaveBeenCalledOnce();
	expect(fs.createFile).not.toHaveBeenCalled();
});
