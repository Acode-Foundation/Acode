import { beforeEach, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => files.has(url),
		writeFile: async (content) => void files.set(url, content),
		createFile: async (name, content) => {
			if (files.has(`${url}/${name}`)) throw new Error("exists");
			files.set(`${url}/${name}`, content);
		},
	}),
}));
vi.mock("utils/Url", () => ({
	default: { join: (...parts) => parts.join("/") },
}));

const { default: writeOrCreateFile } = await import("utils/writeOrCreateFile");

beforeEach(() => files.clear());

it("creates a file, then overwrites it", async () => {
	expect(await writeOrCreateFile("cache", "icon.png", "old")).toBe(
		"cache/icon.png",
	);
	await writeOrCreateFile("cache", "icon.png", "new");
	expect(files.get("cache/icon.png")).toBe("new");
});
