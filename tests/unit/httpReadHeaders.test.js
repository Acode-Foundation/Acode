import { expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn(async () => "data"));
vi.mock("lib/ajax", () => ({ default: { get } }));
vi.mock("utils/encodings", () => ({ decode: vi.fn() }));
for (const name of ["alpine", "externalFs", "ftp", "internalFs", "sftp"]) {
	vi.doMock(`../../src/fileSystem/${name}`, () => ({
		default: { test: () => false },
	}));
}

it.each([
	[{ "X-Purchase-Token": "token" }, [["X-Purchase-Token", "token"]]],
	[undefined, []],
])("sends the headers of a download: %j", async (headers, sent) => {
	const { default: fsOperation } = await import("fileSystem");
	await fsOperation("https://example.test/file").readFile(
		undefined,
		undefined,
		headers,
	);
	const xhr = { setRequestHeader: vi.fn() };
	get.mock.lastCall[1].configure(xhr);
	expect(xhr.setRequestHeader.mock.calls).toEqual(sent);
});

it("can cancel a download that has headers", async () => {
	const { default: fsOperation } = await import("fileSystem");
	const controller = new AbortController();
	await fsOperation("https://example.test/file").readFile(
		undefined,
		undefined,
		{ "X-Purchase-Token": "token" },
		controller.signal,
	);
	const xhr = { setRequestHeader: vi.fn(), abort: vi.fn() };
	get.mock.lastCall[1].configure(xhr);
	expect(xhr.setRequestHeader).toHaveBeenCalledOnce();
	expect(xhr.abort).not.toHaveBeenCalled();
	controller.abort();
	expect(xhr.abort).toHaveBeenCalledOnce();
});
