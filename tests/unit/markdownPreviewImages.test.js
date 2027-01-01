// @vitest-environment happy-dom
import loadLocalImages from "pages/markdownPreview/localImages";
import {
	renderMarkdown,
	resolveMarkdownTarget,
} from "pages/markdownPreview/renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());

vi.mock("fileSystem", () => ({
	default: (url) => ({
		async stat() {
			if (!files.has(url)) throw new Error(`File not found: ${url}`);
			return files.get(url);
		},
		readFile: async () => new ArrayBuffer(1),
	}),
}));

const CONTENT_DIR =
	"content://com.android.externalstorage.documents/tree/primary%3Abook::primary:book/";
const FILE_DIR = "file:///storage/emulated/0/book/";
const SFTP_DIR = "sftp://profile-1/book/";

let blobs;

beforeEach(() => {
	files.clear();
	blobs = [];
	vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
		blobs.push(blob);
		return `blob:test/${blobs.length}`;
	});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("local image MIME type", () => {
	it.each([
		["mime (iOS)", { mime: "image/svg+xml", type: "public.svg" }],
		["type (Android)", { type: "image/svg+xml" }],
		["the file name (Alpine)", {}],
		["the file name over a generic type", { type: "application/octet-stream" }],
	])("comes from %s", async (_source, stat) => {
		files.set(`${FILE_DIR}a.svg`, { name: "a.svg", ...stat });

		const { image, objectUrls } = await preview("![](a.svg)", FILE_DIR);

		expect(blobs[0].type).toBe("image/svg+xml");
		expect(image.getAttribute("src")).toBe("blob:test/1");
		expect(objectUrls).toEqual(["blob:test/1"]);
	});

	it("is generic for an unknown file", async () => {
		files.set(`${FILE_DIR}a.unknown-type`, { name: "a.unknown-type" });

		await preview("![](a.unknown-type)", FILE_DIR);

		expect(blobs[0].type).toBe("application/octet-stream");
	});
});

describe.each([
	["content", CONTENT_DIR],
	["file", FILE_DIR],
])("local image path in a %s URL", (_protocol, directory) => {
	it.each([
		["non-ASCII", "![](.assets/图——1.svg)", ".assets/图——1.svg"],
		["spaced", "![](<a b.svg>)", "a b.svg"],
		["already encoded", "![](a%20b.svg)", "a b.svg"],
		["percent sign", "![](100%.svg)", "100%.svg"],
		["raw HTML", '<img src="图.svg">', "图.svg"],
		["raw HTML with a percent sign", '<img src="100%.svg">', "100%.svg"],
	])("is decoded: %s", async (_name, markdown, path) => {
		files.set(directory + path, { name: path, type: "image/svg+xml" });

		const { image } = await preview(markdown, directory);

		expect(image.getAttribute("data-source-uri")).toBe(directory + path);
		expect(image.getAttribute("src")).toBe("blob:test/1");
	});
});

describe("other image paths", () => {
	it("stay encoded for file systems that decode them", async () => {
		files.set(`${SFTP_DIR}a%20b.svg`, { name: "a b.svg" });

		const { image } = await preview("![](<a b.svg>)", SFTP_DIR);

		expect(image.getAttribute("src")).toBe("blob:test/1");
	});

	it("are left alone when remote", async () => {
		const { image } = await preview(
			"![](https://example.com/a%20b.svg)",
			CONTENT_DIR,
		);

		expect(image.getAttribute("src")).toBe("https://example.com/a%20b.svg");
		expect(blobs).toHaveLength(0);
	});
});

describe("local link path", () => {
	it.each([
		["content", CONTENT_DIR],
		["file", FILE_DIR],
	])("is decoded in a %s URL and keeps its hash", (_protocol, directory) => {
		expect(
			resolveMarkdownTarget(
				"%E5%9B%BE%231.md#%E5%9B%BE",
				`${directory}test.md`,
			),
		).toBe(`${directory}图#1.md#%E5%9B%BE`);
	});

	it("stays encoded for file systems that decode it", () => {
		expect(resolveMarkdownTarget("a%20b.md#top", `${SFTP_DIR}test.md`)).toBe(
			`${SFTP_DIR}a%20b.md#top`,
		);
	});
});

describe("image alt text", () => {
	it("is kept as plain text", async () => {
		files.set(`${FILE_DIR}a.svg`, { name: "a.svg" });

		const { image } = await preview('![A *bold* "claim"](a.svg)', FILE_DIR);

		expect(image.getAttribute("alt")).toBe('A bold "claim"');
	});

	it("is not hidden by the placeholder when the image is missing", async () => {
		const { image, objectUrls } = await preview("![Chart](no.svg)", FILE_DIR);

		expect(image.getAttribute("alt")).toBe("Chart");
		expect(image.hasAttribute("src")).toBe(false);
		expect(objectUrls).toEqual([]);
	});
});

async function preview(markdown, directory) {
	const file = { uri: `${directory}test.md` };
	const container = document.createElement("div");
	container.innerHTML = (await renderMarkdown(markdown, file)).html;
	const objectUrls = await loadLocalImages(container, file);
	return { image: container.querySelector("img"), objectUrls };
}
