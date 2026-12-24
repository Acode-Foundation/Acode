import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

const BYTES = new Uint8Array([104, 105]).buffer;
const NATIVE_BYTES = new Uint8Array([1]).buffer;
const LOCAL = "file:///large.txt";
const CONTENT = "content://provider/large.txt";

it.each([
	["file", LOCAL, true],
	["file resolved natively", LOCAL, false],
	["content", CONTENT, true],
])("reports a memory error when the WebView can't hold a %s", async (name, url, isUrlKnown) => {
	const { read, readNatively } = setup(async () => null, isUrlKnown);
	await expect(read(url)).rejects.toThrow("OutOfMemoryError");
	expect(readNatively).not.toHaveBeenCalled();
});

it.each([
	LOCAL,
	CONTENT,
])("reads %s, including when it is empty", async (url) => {
	for (const bytes of [BYTES, new ArrayBuffer(0)]) {
		const { read } = setup(async () => bytes);
		expect((await read(url)).data).toBe(bytes);
	}
});

it.each([
	LOCAL,
	CONTENT,
])("still reads %s natively when the request fails", async (url) => {
	const { read, readNatively } = setup(async () => {
		throw Error("404");
	});
	expect((await read(url)).data).toBe(NATIVE_BYTES);
	expect(readNatively).toHaveBeenCalledOnce();
});

function setup(ajax, isUrlKnown = true) {
	const readNatively = vi.fn();
	const readInternalUrl = loadSourceModule(
		"src/fileSystem/readInternalUrl.js",
		{
			"lib/ajax": ajax,
		},
	);
	const dependencies = {
		fileSystem: {},
		"dialogs/loader": {},
		"utils/encodings": {},
		"utils/helpers": {},
		"utils/Url": {},
		"./readInternalUrl": readInternalUrl,
	};
	const entry = {
		toInternalURL: () => "https://localhost/large.txt",
		file: (success) => success({}),
	};
	const globals = {
		Bridge: {
			file: {
				toInternalURL: () =>
					isUrlKnown ? "https://localhost/large.txt" : null,
			},
		},
		window: { resolveLocalFileSystemURL: (url, success) => success(entry) },
		FileReader: class {
			readAsArrayBuffer() {
				readNatively();
				this.result = NATIVE_BYTES;
				setTimeout(() => this.onloadend());
			}
		},
		sdcard: {
			formatUri: (url, success) => success(url),
			read: (url, success) => {
				readNatively();
				success(NATIVE_BYTES);
			},
		},
	};
	const load = (name) =>
		loadSourceModule(`src/fileSystem/${name}.js`, dependencies, globals)
			.default;
	const internalFs = load("internalFs");
	const externalFs = load("externalFs");
	return {
		readNatively,
		read: (url) => (url === CONTENT ? externalFs : internalFs).readFile(url),
	};
}
