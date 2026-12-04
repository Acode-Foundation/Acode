import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

describe("search in files regex restarts", () => {
	it("starts a repeated regex search when the previous search never finishes", async () => {
		const context = createSearchContext(
			{ regExp: true },
			{
				indexedEntries: [
					{
						url: "file:///workspace/a.js",
						name: "a.js",
						path: "a.js",
						isDirectory: false,
					},
				],
			},
		);

		await vm.runInContext("searchAll()", context);
		context.searchVersion += 1;
		await vm.runInContext("searchAll()", context);

		expect(context.sendNativeSearch).not.toHaveBeenCalled();
		expect(context.sendMessage).toHaveBeenCalledTimes(2);
		expect(context.sendMessage.mock.calls[0][0]).toBe("search-files");
		expect(context.sendMessage.mock.calls[1][0]).toBe("search-files");
	});

	it("keeps plain text searches on the native path", async () => {
		const context = createSearchContext({ regExp: false });

		await vm.runInContext("searchAll()", context);

		expect(context.sendNativeSearch).toHaveBeenCalledTimes(1);
		expect(context.sendMessage).not.toHaveBeenCalled();
	});

	it("finds regex matches in unopened indexed project files", async () => {
		const url = "file:///workspace/unopened.js";
		const matches = [];
		const context = createSearchContext(
			{ regExp: true, search: "needle" },
			{
				indexedEntries: [
					{
						url,
						name: "unopened.js",
						path: "unopened.js",
						isDirectory: false,
					},
				],
				fileContents: { [url]: "first line\nneedle\nlast line" },
				matches,
			},
		);

		await vm.runInContext("searchAll()", context);

		expect(context.sendNativeSearch).not.toHaveBeenCalled();
		expect(context.sendMessage).toHaveBeenCalledTimes(1);
		expect(matches).toEqual([url]);
	});

	it("replaces regex matches through restartable workers", async () => {
		const context = createReplaceContext({
			search: String.raw`([^\n]+){400}`,
			replace: "",
			regExp: true,
			native: true,
		});

		await vm.runInContext("replaceAll()", context);

		expect(context.sendNativeSearch).not.toHaveBeenCalled();
		expect(context.sendMessage).toHaveBeenCalledTimes(1);
		expect(context.sendMessage.mock.calls[0][0]).toBe("replace-files");
	});
});

function createSearchContext(
	options,
	{ indexedEntries = [], fileContents = {}, matches = [] } = {},
) {
	const context = vm.createContext({
		$search: { value: options.search || "([^\\n]+){400}" },
		getOptions: () => options,
		toRegex: (value) => new RegExp(value, "g"),
		searchVersion: 1,
		waitForFileListIfReady: vi.fn(async () => {}),
		addEvents: vi.fn(),
		files: vi.fn(() => []),
		fileIndex: {
			query: vi.fn(async ({ cursor = 0, limit = 1000 }) => {
				const entries = indexedEntries.slice(cursor, cursor + limit);
				const nextCursor = cursor + entries.length;
				const hasMore = nextCursor < indexedEntries.length;
				return { entries, cursor: hasMore ? nextCursor : null, hasMore };
			}),
		},
		Tree: {
			fromJSON: (entry) => ({ ...entry, toJSON: () => entry }),
		},
		helpers: { isBinary: () => false },
		addedFolder: [{ url: "file:///workspace", listFiles: true }],
		editorManager: { files: [] },
		searchResult: {
			setGhostText: vi.fn(),
			removeGhostText: vi.fn(),
		},
		strings: { "searching...": "searching", "no result": "no result" },
		$progress: {},
		$indexStatus: {},
		words: [],
		fileNames: [],
		supportsNativeSearch: () => true,
		sendNativeSearch: vi.fn(),
		sendMessage: vi.fn((action, searchedFiles, search) => {
			for (const file of searchedFiles) {
				const regex = new RegExp(search.source, search.flags);
				if (regex.test(fileContents[file.url] || "")) matches.push(file.url);
			}
		}),
	});
	vm.runInContext(
		source.slice(
			source.indexOf("async function searchAll()"),
			source.indexOf("async function readSearchFileContent"),
		) +
			source.slice(
				source.indexOf("async function getNativeIndexedFiles"),
				source.indexOf("async function waitForFileListIfReady"),
			) +
			source.slice(
				source.indexOf("function canSearchNatively"),
				source.indexOf("function cancelNativeSearch"),
			),
		context,
	);
	return context;
}

function createReplaceContext({ search, replace, regExp, native }) {
	const context = vm.createContext({
		$search: { value: search },
		$replace: { value: replace },
		filesSearched: [{ url: "file:///a.js" }, { url: "file:///b.js" }],
		filesReplaced: [],
		replacing: false,
		activeReplaceTasks: 0,
		terminateWorker: vi.fn(),
		getOptions: () => ({ regExp }),
		toRegex: (value) => new RegExp(value, "g"),
		supportsNativeSearch: () => native,
		sendNativeSearch: vi.fn(),
		sendMessage: vi.fn(),
	});
	vm.runInContext(
		source.slice(
			source.indexOf("async function replaceAll()"),
			source.indexOf("function sendMessage("),
		) +
			source.slice(
				source.indexOf("function canSearchNatively"),
				source.indexOf("function cancelNativeSearch"),
			),
		context,
	);
	return context;
}
