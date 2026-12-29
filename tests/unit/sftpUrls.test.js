import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("lib/withLocalNetworkPermission", () => ({ default: (run) => run() }));
vi.mock("utils/helpers", () => ({
	default: { defineDeprecatedProperty: vi.fn() },
}));
vi.mock("utils/mimeTypes", () => ({
	default: async () => ({ lookup: () => "text/plain" }),
}));
vi.mock("utils/encodings", () => ({}));
vi.mock("fileSystem/internalFs", () => ({
	default: { delete: vi.fn(), writeFile: vi.fn() },
}));

import internalFs from "fileSystem/internalFs";
import Sftp from "fileSystem/sftp";

describe("SFTP URLs", () => {
	const stat = vi.fn((path, resolve) => resolve({ url: path }));

	beforeEach(() => {
		stat.mockClear();
		globalThis.sftp = {
			isConnected: (resolve) => resolve("profile-1"),
			lsDir: (_path, resolve) =>
				resolve(
					["/app/+page.svelte", "/app/50%.txt", "/app/a%20b.txt"].map(
						(url) => ({ url }),
					),
				),
			rename: vi.fn((_source, _target, resolve) => resolve()),
			stat,
		};
	});

	it("reopens listed files whose names contain + or %", async () => {
		const files = await Sftp.fromUrl("sftp://profile-1/app").lsDir();
		for (const { url } of files) await Sftp.fromUrl(url).stat();

		expect(stat.mock.calls.map(([path]) => path)).toEqual([
			"/app/+page.svelte",
			"/app/50%.txt",
			"/app/a%20b.txt",
		]);
	});

	it("moves files into folders whose names contain %", async () => {
		const file = Sftp.fromUrl("sftp://profile-1/app/a.txt");
		expect(await file.moveTo("sftp://profile-1/50%25")).toBe(
			"sftp://profile-1/50%25/a.txt",
		);
		expect(sftp.rename.mock.calls[0].slice(0, 2)).toEqual([
			"/app/a.txt",
			"/50%/a.txt",
		]);
	});

	it("does not move over an entry with the same name", async () => {
		vi.stubGlobal("strings", { "file already exists": "File already exists" });
		stat.mockImplementationOnce((path, resolve) =>
			resolve({ url: path, exists: true }),
		);
		const folder = Sftp.fromUrl("sftp://profile-1/app/lib");
		await expect(folder.moveTo("sftp://profile-1/other")).rejects.toThrow(
			"File already exists",
		);
		expect(sftp.rename).not.toHaveBeenCalled();
	});

	it("uploads the bytes of a copied file instead of sending them as text", async () => {
		vi.stubGlobal("CACHE_STORAGE", "file:///cache/");
		String.prototype.hashCode ??= () => "hash";
		sftp.createFile = vi.fn((_path, _content, resolve) => resolve());
		sftp.putFile = vi.fn((_remote, _local, resolve) => resolve());
		const content = new Uint8Array([0, 255]).buffer;
		const folder = Sftp.fromUrl("sftp://profile-1/app");

		expect(await folder.createFile("50%.bin", content)).toBe(
			"sftp://profile-1/app/50%25.bin",
		);
		expect(sftp.createFile.mock.calls[0].slice(0, 2)).toEqual([
			"/app/50%.bin",
			"",
		]);
		expect(internalFs.writeFile.mock.calls[0][1]).toBe(content);
		expect(sftp.putFile.mock.calls[0][0]).toBe("/app/50%.bin");
	});

	it.each([
		["50%25.txt", "/app/50%.txt"],
		["a%2520b.txt", "/app/a%20b.txt"],
	])("copies %s under its own name", async (name, target) => {
		vi.stubGlobal("CACHE_STORAGE", "file:///cache/");
		String.prototype.hashCode ??= () => "hash";
		sftp.getFile = (_remote, _local, resolve) => resolve();
		sftp.putFile = vi.fn((_remote, _local, resolve) => resolve());
		const file = Sftp.fromUrl(`sftp://profile-1/src/${name}`);

		expect(await file.copyTo("sftp://profile-1/app")).toBe(
			`sftp://profile-1/app/${name}`,
		);
		expect(sftp.putFile.mock.calls[0][0]).toBe(target);
	});

	it("lists links whose target can't be read", async () => {
		sftp.lsDir = (_path, resolve) =>
			resolve([{ url: "/proc/2/exe", isLink: true }]);
		const [link] = await Sftp.fromUrl("sftp://profile-1/proc/2").lsDir();

		expect(link.url).toBe("sftp://profile-1/proc/2/exe");
		expect(link.linkTarget).toBeUndefined();
	});
});
