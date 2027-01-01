import rankMatches from "utils/fuzzyMatch";
import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

const README = file("README.md");
const MAIN = file("src/main.js");
const INDEX = file("src/main/index.js");

it("lists open files, then recent ones, then the rest", async () => {
	const { search } = setup({
		open: [{ id: "1", name: "new.txt" }],
		recent: [INDEX.url, MAIN.url],
		indexed: [README, MAIN, INDEX],
	});

	expect(await search("")).toEqual(["1", INDEX.url, MAIN.url, README.url]);
});

it("finds recent files that are not in the first page of the index", async () => {
	const { search } = setup({
		recent: [MAIN.url],
		indexed: [README, MAIN],
		pageSize: 1,
	});

	expect(await search("")).toEqual([MAIN.url, README.url]);
});

it("ranks matching names before matching folders", async () => {
	const { search, query } = setup({ indexed: [INDEX, README, MAIN] });

	expect(await search("main")).toEqual([MAIN.url, INDEX.url]);
	expect(query).toHaveBeenCalledExactlyOnceWith({
		roots: ["file:///app"],
		text: "main",
		fuzzy: true,
		limit: 300,
		cursor: 0,
	});
});

it("finds an open file by its path", async () => {
	const { search } = setup({
		open: [
			{ id: "1", uri: MAIN.url, name: MAIN.name, location: "file:///app/src" },
		],
		indexed: [MAIN],
	});

	expect(await search("src/main.js")).toEqual([MAIN.url]);
});

it("looks past pages of files that only have the letters far apart", async () => {
	const match = file("a/b.txt");
	const others = Array.from({ length: 1500 }, (_, i) => file(`xaxb${i}.txt`));
	const { search, query } = setup({ indexed: [...others, match] });

	expect(await search("ab")).toEqual([match.url]);
	expect(query.mock.calls.map(([{ cursor }]) => cursor)).toEqual([
		0, 300, 1300,
	]);
});

it("looks at a limited number of pages", async () => {
	const others = Array.from({ length: 9000 }, (_, i) => file(`xaxb${i}.txt`));
	const { search, query } = setup({ indexed: others });

	expect(await search("ab")).toEqual([]);
	expect(query).toHaveBeenCalledTimes(5);
});

it("stops looking when the text changes or there are enough matches", async () => {
	const matches = Array.from({ length: 900 }, (_, i) => file(`ab${i}.txt`));
	const others = Array.from({ length: 900 }, (_, i) => file(`xaxb${i}.txt`));
	const enough = setup({ indexed: matches });
	await enough.search("ab");
	expect(enough.query).toHaveBeenCalledTimes(1);

	const outdated = setup({ indexed: others });
	const first = outdated.search("ab");
	await Promise.all([first, outdated.search("xaxb1")]);
	expect(
		outdated.query.mock.calls.filter(([{ text }]) => text === "ab"),
	).toHaveLength(1);
});

it("shows a file that is open and indexed once", async () => {
	const { search } = setup({
		open: [{ id: "1", uri: MAIN.url, name: MAIN.name, location: "src" }],
		indexed: [MAIN],
	});

	expect(await search("main")).toEqual([MAIN.url]);
});

function setup({ open = [], recent = [], indexed = [], pageSize = 1000 }) {
	const palette = vi.fn();
	const query = vi.fn(async ({ url, limit, cursor = 0 }) => {
		if (url) return { entries: indexed.filter((entry) => entry.url === url) };
		const end = cursor + Math.min(limit, pageSize);
		return {
			entries: indexed.slice(cursor, end),
			hasMore: end < indexed.length,
			cursor: end < indexed.length ? end : null,
		};
	});
	const files = Object.assign(() => [], { on: vi.fn(), off: vi.fn() });
	const { default: findFile } = loadSourceModule(
		"src/palettes/findFile/index.js",
		{
			"components/palette": asDefault(palette),
			"lib/fileIndex": asDefault({ supports: () => true, query }),
			"lib/fileList": asDefault(files),
			"lib/openFile": asDefault(vi.fn()),
			"lib/openFolder": {
				addedFolder: [{ url: "file:///app", listFiles: true }],
			},
			"lib/recents": asDefault({ files: recent }),
			"utils/fuzzyMatch": asDefault(rankMatches),
			"utils/helpers": asDefault({
				getIconForFile: () => "",
				getVirtualPath: (path) => path,
			}),
			"../paletteItem": asDefault(({ title }) => title),
		},
		{ editorManager: { files: open }, strings: {} },
	);
	findFile();
	const [generateHints] = palette.mock.calls[0];

	return {
		query,
		search: async (text) =>
			Array.from(await generateHints({}, text), ({ value }) => value),
	};
}

function file(path) {
	return {
		name: path.split("/").pop(),
		path: `app/${path}`,
		url: `file:///app/${path}`,
	};
}

function asDefault(value) {
	return { __esModule: true, default: value };
}
