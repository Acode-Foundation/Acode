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
vi.mock("fileSystem/internalFs", () => ({ default: {} }));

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
			rename: (_source, _target, resolve) => resolve(),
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
	});
});
