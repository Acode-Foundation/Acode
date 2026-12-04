// @vitest-environment happy-dom

import { createSearchResultView } from "sidebarApps/searchInFiles/cmResultView";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("utils/helpers", () => ({
	default: { getIconForFile: (name) => `icon-${name}` },
}));

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

describe("search in files incremental file edit", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("re-searches only the edited file without restarting a full folder search", async () => {
		const fileContents = {
			"file:///a.js": "const a = needle;",
			"file:///b.js": "const b = needle;\nconst b2 = other;",
			"file:///c.js": "const c = needle;",
		};
		const openFiles = [{ uri: "file:///b.js", name: "b.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "const a = needle;"),
		]);
		harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
			makeMatch(0, "const b = needle;"),
		]);
		harness.seedFileResult({ name: "c.js", url: "file:///c.js" }, [
			makeMatch(0, "const c = needle;"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///b.js"] =
			"const b = needle;\nconst b2 = needle;\nconst b3 = needle;";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.replaceLinesSpy).toHaveBeenCalledTimes(1);
		expect(harness.fullSearchSpy).not.toHaveBeenCalled();
		expect(harness.nativeSearchSpy).not.toHaveBeenCalled();
		expect(harness.sendMessageSpy).not.toHaveBeenCalled();
		expect(harness.workerRuns).toEqual([["file:///b.js"]]);
		expect(harness.dirtyMarks).toContain("file:///b.js");

		expect(harness.context.resultOverview).toEqual({
			filesCount: 3,
			matchesCount: 5,
		});
		expect(harness.context.fileNames.map((file) => file.count)).toEqual([
			1, 3, 1,
		]);
		expect(harness.getText()).toBe(
			"a.js\n\t1: const a = needle;\nb.js\n\t1: const b = needle;\n\t2: const b2 = needle;\n\t3: const b3 = needle;\nc.js\n\t1: const c = needle;",
		);
	});

	it("removes a file cleanly when edits leave zero matches and shifts later indices", async () => {
		const fileContents = {
			"file:///a.js": "const a = needle;",
			"file:///b.js": "const b = needle;",
			"file:///c.js": "const c = needle;",
		};
		const openFiles = [{ uri: "file:///b.js", name: "b.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "const a = needle;"),
		]);
		harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
			makeMatch(0, "const b = needle;"),
		]);
		harness.seedFileResult({ name: "c.js", url: "file:///c.js" }, [
			makeMatch(0, "const c = needle;"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///b.js"] = "const b = clean;";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: 2,
		});
		expect(harness.context.filesSearched.map((file) => file.url)).toEqual([
			"file:///a.js",
			"file:///c.js",
		]);
		expect(harness.context.fileNames.map((file) => file.name)).toEqual([
			"a.js",
			"c.js",
		]);
		expect(harness.getText()).toBe(
			"a.js\n\t1: const a = needle;\nc.js\n\t1: const c = needle;",
		);
		expect(
			harness.context.results
				.filter((entry) => entry.position)
				.map((e) => e.file),
		).toEqual([0, 1]);
	});

	it("inserts a file that previously had zero matches and clears ghost text when empty", async () => {
		const fileContents = {
			"file:///d.js": "no match yet",
		};
		const openFiles = [{ uri: "file:///d.js", name: "d.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.context.searchResult.setGhostText("No result");
		fileContents["file:///d.js"] = "found needle here";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.getGhostText()).toBeNull();
		expect(harness.context.resultOverview).toEqual({
			filesCount: 1,
			matchesCount: 1,
		});
		expect(harness.getText()).toBe("d.js\n\t1: found needle here");

		fileContents["file:///d.js"] = "removed again";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.context.resultOverview).toEqual({
			filesCount: 0,
			matchesCount: 0,
		});
		expect(harness.getGhostText()).toBe("No result");
	});

	it("coalesces multiple edited files within the debounce window into one incremental run", async () => {
		const fileContents = {
			"file:///a.js": "a needle",
			"file:///b.js": "b needle",
			"file:///c.js": "c needle",
		};
		const openFiles = [
			{ uri: "file:///a.js", name: "a.js" },
			{ uri: "file:///c.js", name: "c.js" },
		];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "a needle"),
		]);
		harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
			makeMatch(0, "b needle"),
		]);
		harness.seedFileResult({ name: "c.js", url: "file:///c.js" }, [
			makeMatch(0, "c needle"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///a.js"] = "a needle\na needle two";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(100);
		fileContents["file:///c.js"] = "c updated";
		harness.triggerContentChanged(openFiles[1]);
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.workerRuns).toEqual([["file:///a.js", "file:///c.js"]]);
		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: 3,
		});
		expect(harness.getText()).toBe(
			"a.js\n\t1: a needle\n\t2: a needle two\nb.js\n\t1: b needle",
		);
	});

	it("ignores edits without an active query and defers edits while a full search is running", async () => {
		const noQueryHarness = createIncrementalHarness({
			query: "",
			fileContents: { "file:///a.js": "needle" },
			openFiles: [{ uri: "file:///a.js", name: "a.js" }],
		});
		noQueryHarness.triggerContentChanged({ uri: "file:///a.js", name: "a.js" });
		await vi.advanceTimersByTimeAsync(300);
		expect(noQueryHarness.workerRuns).toEqual([]);

		const fileContents = { "file:///a.js": "a needle" };
		const runningHarness = createIncrementalHarness({
			query: "needle",
			fileContents,
			openFiles: [{ uri: "file:///a.js", name: "a.js" }],
			searching: true,
		});
		runningHarness.context.activeSearchTasks = 1;
		runningHarness.triggerContentChanged({ uri: "file:///a.js", name: "a.js" });
		await vi.advanceTimersByTimeAsync(300);
		expect(runningHarness.workerRuns).toEqual([]);

		await runningHarness.finishFullSearch();
		await Promise.resolve();
		expect(runningHarness.workerRuns).toEqual([["file:///a.js"]]);
		expect(runningHarness.getText()).toBe("a.js\n\t1: a needle");
	});

	it("cancels pending incremental edits on full search reset and keeps rename triggering full search", async () => {
		const fileContents = { "file:///a.js": "a needle" };
		const openFiles = [{ uri: "file:///a.js", name: "a.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.triggerContentChanged(openFiles[0]);
		harness.triggerInput();
		await vi.advanceTimersByTimeAsync(300);
		expect(harness.workerRuns).toEqual([]);
		expect(harness.fullSearchSpy).toHaveBeenCalledTimes(1);

		harness.triggerRename(openFiles[0]);
		expect(harness.fullSearchSpy).toHaveBeenCalledTimes(2);
	});

	it("merges interleaved result blocks for a file when updated incrementally", async () => {
		const fileContents = {
			"file:///a.js": "a needle 1\na needle 2\na needle 3",
			"file:///b.js": "b needle",
		};
		const openFiles = [{ uri: "file:///a.js", name: "a.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "a needle 1"),
		]);
		harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
			makeMatch(0, "b needle"),
		]);
		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(1, "a needle 2"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///a.js"] = "a needle updated";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: 2,
		});
		expect(harness.getText()).toBe(
			"a.js\n\t1: a needle updated\nb.js\n\t1: b needle",
		);
	});

	it("preserves folds on untouched files and updates count badges in cmResultView", async () => {
		const fileContents = {
			"file:///a.js": "const a = needle;",
			"file:///b.js": "const b = needle;",
			"file:///c.js": "const c = needle;",
		};
		const openFiles = [{ uri: "file:///b.js", name: "b.js" }];
		const harness = createIncrementalHarness({
			fileContents,
			openFiles,
			useRealResultView: true,
		});

		try {
			harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
				makeMatch(0, "const a = needle;"),
			]);
			harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
				makeMatch(0, "const b = needle;"),
			]);
			harness.seedFileResult({ name: "c.js", url: "file:///c.js" }, [
				makeMatch(0, "const c = needle;"),
			]);
			await vi.advanceTimersByTimeAsync(20);

			const headers = [...harness.container.querySelectorAll(".cm-fileName")];
			expect(headers).toHaveLength(3);
			expect(harness.container.querySelectorAll(".cm-line")).toHaveLength(6);
			expect(headers[2].querySelector(".keyboard_arrow_up")).not.toBeNull();
			headers[2].dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
			expect(
				harness.container.querySelectorAll(".keyboard_arrow_down"),
			).toHaveLength(1);
			expect(harness.container.querySelectorAll(".cm-line")).toHaveLength(5);

			fileContents["file:///b.js"] =
				"const b = needle;\nconst b2 = needle;\nconst b3 = needle;";
			harness.triggerContentChanged(openFiles[0]);
			await vi.advanceTimersByTimeAsync(300);
			await Promise.resolve();

			expect(
				[...harness.container.querySelectorAll(".cm-fileCount")].map(
					(el) => el.textContent,
				),
			).toEqual(["1", "3", "1"]);
			expect(
				harness.container.querySelectorAll(".keyboard_arrow_down"),
			).toHaveLength(1);
			expect(harness.container.querySelectorAll(".cm-line")).toHaveLength(7);

			fileContents["file:///b.js"] = "const b = clean;";
			harness.triggerContentChanged(openFiles[0]);
			await vi.advanceTimersByTimeAsync(300);
			await Promise.resolve();

			expect(
				[...harness.container.querySelectorAll(".cm-fileCount")].map(
					(el) => el.textContent,
				),
			).toEqual(["1", "1"]);
			expect(
				harness.container.querySelectorAll(".keyboard_arrow_down"),
			).toHaveLength(1);
			expect(harness.container.querySelectorAll(".cm-line")).toHaveLength(3);
		} finally {
			harness.cleanup();
		}
	});

	it("handles large file updates without exceeding argument spread limits", async () => {
		const lineCount = 130000;
		const largeMatchContent = Array.from(
			{ length: lineCount },
			(_, idx) => `needle-${idx}`,
		).join("\n");
		const fileContents = {
			"file:///a.js": "const a = needle;",
			"file:///b.js": "const b = needle;",
		};
		const openFiles = [{ uri: "file:///b.js", name: "b.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });

		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "const a = needle;"),
		]);
		harness.seedFileResult({ name: "b.js", url: "file:///b.js" }, [
			makeMatch(0, "const b = needle;"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///b.js"] = largeMatchContent;
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.replaceLinesSpy).toHaveBeenCalled();
		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: lineCount + 1,
		});
		expect(harness.context.fileNames[1].count).toBe(lineCount);
		expect(harness.context.results).toHaveLength(lineCount + 3);
	});
});

function createIncrementalHarness({
	query = "needle",
	fileContents = {},
	openFiles = [],
	listedFiles = {},
	folders = [],
	searching = false,
	replacing = false,
	useRealResultView = false,
} = {}) {
	vi.useFakeTimers();

	let text = "";
	let ghostText = null;
	let container = null;
	let resultView = null;
	const workerRuns = [];
	const dirtyMarks = [];
	const fullSearchSpy = vi.fn();
	const nativeSearchSpy = vi.fn();
	const sendMessageSpy = vi.fn();
	const replaceLinesSpy = vi.fn((startLine, endLine, replacement = "") => {
		if (ghostText !== null) {
			ghostText = null;
			text = replacement || "";
			return;
		}
		if (!text) {
			text = replacement || "";
			return;
		}
		const lines = text.split("\n");
		const safeStart = Math.max(0, Math.min(startLine, lines.length));
		const safeEnd = Math.max(safeStart, Math.min(endLine, lines.length));
		const nextText = replacement || "";
		if (!nextText && safeStart < safeEnd) {
			text = lines.slice(0, safeStart).concat(lines.slice(safeEnd)).join("\n");
			return;
		}
		if (safeStart === safeEnd && !nextText) return;
		const inserted = nextText.split("\n");
		text = lines
			.slice(0, safeStart)
			.concat(inserted, lines.slice(safeEnd))
			.join("\n");
	});

	const context = vm.createContext({
		filesSearched: [],
		fileNames: [],
		words: [],
		results: [],
		MAX_HL_WORDS: 400,
		FILE_EDIT_DEBOUNCE_MS: 250,
		ROW_SPLICE_CHUNK_SIZE: 10000,
		searchVersion: 1,
		searching,
		replacing,
		activeSearchTasks: 0,
		activeReplaceTasks: 0,
		nativeSearchId: null,
		currentSearchRegex: query ? new RegExp(query, "gm") : null,
		pendingResultText: "",
		pendingResultFlush: 0,
		pendingDiscoveryVersion: null,
		editedFileSearchTimer: 0,
		pendingEditedFiles: new Set(),
		activeIncrementalFiles: new Set(),
		incrementalWorker: null,
		incrementalSearchVersion: 0,
		TIMEOUT: Symbol("timeout"),
		$search: { value: query },
		$caseSensitive: { el: {} },
		$wholeWord: { el: {} },
		$regExp: { el: {} },
		$useIndex: { el: {} },
		$exclude: { el: {} },
		$include: { el: {} },
		store: {},
		$error: { value: "" },
		$progress: { value: 0 },
		$indexStatus: { value: "" },
		$resultOverview: {
			innerHTML: "",
			classList: { add() {}, remove() {} },
		},
		resultOverview: Object.defineProperty(
			{
				filesCount: 0,
				matchesCount: 0,
			},
			"reset",
			{
				value() {
					this.filesCount = 0;
					this.matchesCount = 0;
				},
			},
		),
		strings: {
			"no result": "No result",
			"search result": "{files} files, {matches} matches",
			"invalid regex": "Invalid regex: {message}",
		},
		Tree: class MockTree {
			constructor(name, url, isDirectory) {
				this.name = name;
				this.url = url;
				this.isDirectory = isDirectory;
			}
			toJSON() {
				return {
					name: this.name,
					url: this.url,
					path: this.path,
					isDirectory: Boolean(this.isDirectory),
				};
			}
			static fromJSON(json) {
				const tree = new MockTree(json.name, json.url, json.isDirectory);
				tree.path = json.path;
				return tree;
			}
		},
		files: (uri) => (typeof uri === "string" ? listedFiles[uri] || null : []),
		addedFolder: folders,
		editorManager: {
			files: openFiles,
			getFile: (uri) => openFiles.find((file) => file.uri === uri) || null,
		},
		helpers: {
			isBinary: (file) => {
				const url = typeof file === "string" ? file : file?.url || "";
				return url.endsWith(".png");
			},
			showInterstitialIfReady: vi.fn().mockResolvedValue(undefined),
		},
		escapeStringRegexp: (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
		getOptions: () => ({
			caseSensitive: true,
			wholeWord: false,
			regExp: false,
			exclude: "",
			include: "",
		}),
		readSearchFileContent: async (uri) => fileContents[uri] ?? "",
		markIndexDirty: (urls) => dirtyMarks.push(...urls),
		searchAll: fullSearchSpy,
		sendNativeSearch: nativeSearchSpy,
		sendMessage: sendMessageSpy,
		terminateWorker: vi.fn(),
		cancelNativeSearch: vi.fn(),
		clearPendingResultText: vi.fn(),
		clearNativeResultQueue: vi.fn(),
		resetResultScroll: vi.fn(),
		removeEvents: vi.fn(),
		$resultHeader: { classList: { toggle() {} } },
		debounceSearch: fullSearchSpy,
		window: {
			requestAnimationFrame: (cb) => setTimeout(cb, 16),
			cancelAnimationFrame: (id) => clearTimeout(id),
			log: vi.fn(),
		},
		console,
		setTimeout,
		clearTimeout,
		getWorker: () => {
			const worker = {
				onmessage: null,
				onerror: null,
				postMessage(message) {
					if (message.action === "search-files") {
						workerRuns.push(message.data.files.map((file) => file.url));
						queueMicrotask(async () => {
							for (const file of message.data.files) {
								const content = fileContents[file.url] ?? "";
								const regex = new RegExp(
									message.data.search.source,
									message.data.search.flags,
								);
								const matches = [];
								const lines = content.split("\n");
								for (let row = 0; row < lines.length; row += 1) {
									regex.lastIndex = 0;
									let match;
									while ((match = regex.exec(lines[row]))) {
										matches.push({
											match: match[0],
											renderText: match[0],
											line: lines[row],
											position: {
												start: { row, column: match.index },
												end: { row, column: match.index + match[0].length },
											},
										});
										if (!regex.global) break;
									}
								}
								if (matches.length) {
									await worker.onmessage?.({
										target: worker,
										data: {
											action: "search-result",
											id: 1,
											data: { file, matches, limited: false },
										},
									});
								}
							}
							await worker.onmessage?.({
								target: worker,
								data: { action: "done-searching" },
							});
						});
					}
				},
				terminate: vi.fn(),
			};
			return worker;
		},
	});

	if (useRealResultView) {
		container = document.createElement("div");
		document.body.append(container);
		resultView = createSearchResultView(container, {
			getWords: () => context.words,
			getFileInfo: (line) => context.fileNames[context.results[line]?.file],
			getRegex: () => context.currentSearchRegex,
		});
		context.searchResult = resultView;
	} else {
		context.searchResult = {
			setValue(value) {
				ghostText = null;
				text = value;
			},
			insert(value) {
				ghostText = null;
				text += value;
			},
			replaceLines: replaceLinesSpy,
			setGhostText(value) {
				ghostText = value;
				text = value;
			},
			removeGhostText() {
				ghostText = null;
				text = "";
			},
		};
	}

	const sliceBetween = (startMarker, endMarker) => {
		const start = source.indexOf(startMarker);
		if (start < 0) throw new Error(`Missing marker: ${startMarker}`);
		const end = endMarker ? source.indexOf(endMarker, start) : source.length;
		if (end < 0) throw new Error(`Missing end marker: ${endMarker}`);
		return source.slice(start, end);
	};

	const code = [
		sliceBetween(
			"function appendSearchResult(data)",
			"function enqueueNativeSearchResults",
		),
		sliceBetween(
			"function groupMatchesForDisplay(",
			"async function finishReplaceTask(",
		),
		sliceBetween("function onInput(", "async function searchAll("),
		sliceBetween("function appendSearchResultText(", "function withTimeout("),
		sliceBetween("function searchResultText(", "function Textarea("),
		sliceBetween("function toRegex(", "/**\n * On cursor change"),
		sliceBetween("function onFileAdded(", "function rememberResultScroll("),
	].join("\n");

	vm.runInContext(code, context);

	return {
		context,
		workerRuns,
		dirtyMarks,
		fullSearchSpy,
		nativeSearchSpy,
		sendMessageSpy,
		replaceLinesSpy,
		getText: () => (resultView ? resultView.view.state.doc.toString() : text),
		getGhostText: () => ghostText,
		resultView,
		container,
		seedFileResult(file, matches, limited = false) {
			context.batch = { file, matches, limited };
			vm.runInContext("appendSearchResult(batch)", context);
		},
		triggerContentChanged(file) {
			context.editedFile = file;
			vm.runInContext("onEditorFileContentChanged(editedFile)", context);
		},
		triggerRename(file) {
			context.editedFile = file;
			vm.runInContext("onEditorFileUpdate(editedFile)", context);
		},
		triggerInput() {
			vm.runInContext("onInput()", context);
		},
		finishFullSearch() {
			return vm.runInContext("finishSearchTask(searchVersion)", context);
		},
		cleanup() {
			resultView?.view.destroy();
			container?.remove();
		},
	};
}

function makeMatch(row, line, word = "needle") {
	const column = Math.max(0, line.indexOf(word));
	return {
		match: word,
		renderText: word,
		line,
		position: {
			start: { row, column },
			end: { row, column: column + word.length },
		},
	};
}
