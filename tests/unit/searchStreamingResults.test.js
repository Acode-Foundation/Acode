// @vitest-environment happy-dom

import { createSearchResultView } from "sidebarApps/searchInFiles/cmResultView";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, it, vi } from "vitest";

vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("utils/helpers", () => ({
	default: { getIconForFile: (name) => `icon-${name}` },
}));

it("appends interleaved batches without losing matches or counting files twice", () => {
	const source = readFileSync(
		`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
		"utf8",
	);
	let text = "";
	const context = vm.createContext({
		filesSearched: [],
		fileNames: [],
		words: [],
		results: [],
		Tree: { fromJSON: (file) => file },
		resultOverview: { filesCount: 0, matchesCount: 0 },
		searchPatterns: { hold() {} },
		getSearchPattern() {},
		$resultOverview: {},
		searchResultText: () => "",
		MAX_HL_WORDS: 0,
		searchResult: {
			setValue(value) {
				text = value;
			},
		},
		appendSearchResultText(value) {
			text += value;
		},
	});
	vm.runInContext(
		source.slice(
			source.indexOf("function appendSearchResult(data)"),
			source.indexOf("function enqueueNativeSearchResults"),
		) +
			source.slice(
				source.indexOf("function groupMatchesForDisplay"),
				source.indexOf("async function finishSearchTask"),
			),
		context,
	);
	const add = (url, row, limited = false) => {
		context.batch = {
			file: { name: url, url },
			matches: [{ line: "match", position: { start: { row, column: 0 } } }],
			limited,
		};
		vm.runInContext("appendSearchResult(batch)", context);
	};
	add("a", 0);
	add("a", 1);
	add("b", 0);
	add("a", 2, true);
	expect(context.resultOverview).toEqual({ filesCount: 2, matchesCount: 4 });
	expect(context.fileNames.map((file) => file.count)).toEqual([3, 1]);
	expect(text).toBe(
		"a\n\t1: match\n\t2: match\nb\n\t1: match\na\n\t3: match\n\t... result limit reached for this file",
	);
	expect(context.results.filter((r) => r.position).map((r) => r.file)).toEqual([
		0, 0, 1, 0,
	]);
	const container = document.createElement("div");
	document.body.append(container);
	const resultView = createSearchResultView(container, {
		getFileInfo: (line) => context.fileNames[context.results[line]?.file],
		getWords: () => [],
	});
	try {
		resultView.setValue(text);
		expect(
			[...container.querySelectorAll(".cm-fileCount")].map(
				(el) => el.textContent,
			),
		).toEqual(["3", "1", "3"]);
		expect(container.querySelectorAll(".icon-a")).toHaveLength(2);
		expect(container.querySelectorAll(".icon-b")).toHaveLength(1);
	} finally {
		resultView.view.destroy();
		container.remove();
	}
});

it("shows appended results the same as results set at once", () => {
	const a = { name: "a", count: 1 };
	const b = { name: "b", count: 1 };
	const c = { name: "c", count: 1 };
	const files = [a, a];
	const lines = ["a", "\t1: match"];
	const container = document.createElement("div");
	document.body.append(container);
	const options = {
		getFileInfo: (line) => files[line],
		getWords: () => [],
	};
	const streamed = createSearchResultView(container, options);
	const complete = createSearchResultView(container, options);
	const append = (file, ...newLines) => {
		file.count += newLines.filter((line) => line.startsWith("\t")).length;
		files.push(...newLines.map(() => file));
		lines.push(...newLines);
		streamed.insert(`\n${newLines.join("\n")}`);
		complete.setValue(lines.join("\n"));
		expect(streamed.view.contentDOM.innerHTML).toBe(
			complete.view.contentDOM.innerHTML,
		);
	};
	try {
		streamed.setValue(lines.join("\n"));
		append(a, "\t2: match");
		append(b, "b", "\t1: match");
		append(c, "c", "\t1: match", "\t2: match");
		append(a, "a", "\t3: match");
		append(a, "\t4: match");
	} finally {
		streamed.view.destroy();
		complete.view.destroy();
		container.remove();
	}
});

it("shows as many native results per frame as the time budget allows", () => {
	const source = readFileSync(
		`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
		"utf8",
	);
	let now = 0;
	const shown = [];
	const context = vm.createContext({
		searchVersion: 1,
		nativeResultFrame: 1,
		nativeResultCursor: 0,
		nativeResultQueue: Array.from({ length: 20 }, (_, index) => index),
		pendingNativeSearchFinishVersion: null,
		performance: { now: () => now },
		scheduleNativeResultDrain: vi.fn(),
		appendSearchResult(result) {
			now += 1;
			shown.push(result);
		},
	});
	vm.runInContext(
		source.slice(
			source.indexOf("function drainNativeSearchResults"),
			source.indexOf("function clearNativeResultQueue"),
		),
		context,
	);
	vm.runInContext("drainNativeSearchResults(1)", context);
	expect(shown).toHaveLength(8);
	expect(context.scheduleNativeResultDrain).toHaveBeenCalledOnce();
});

it("loads results only a limited distance below the visible rows", () => {
	const source = readFileSync(
		`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
		"utf8",
	);
	const frames = [];
	const inserted = [];
	const context = vm.createContext({
		RESULT_LINES_AHEAD: 2000,
		pendingResultTexts: [],
		pendingResultFlush: 0,
		hasOutdatedHeaders: false,
		searchResult: {
			linesBelowViewport: 0,
			insert(text) {
				if (!text) return;
				inserted.push(text);
				this.linesBelowViewport += text.length * 1500;
			},
		},
		window: { requestAnimationFrame: (callback) => frames.push(callback) },
	});
	vm.runInContext(
		source.slice(
			source.indexOf("function appendSearchResultText("),
			source.indexOf("const TIMEOUT = Symbol"),
		),
		context,
	);
	const runFrames = () => {
		while (frames.length) frames.shift()();
	};
	for (const text of ["a", "b", "c", "d", "e"]) {
		vm.runInContext(`appendSearchResultText("${text}", 1500)`, context);
	}
	runFrames();
	expect(inserted).toEqual(["ab"]);

	vm.runInContext("schedulePendingResultText()", context);
	expect(frames).toHaveLength(0);

	context.searchResult.linesBelowViewport = 1000;
	vm.runInContext("schedulePendingResultText()", context);
	runFrames();
	expect(inserted).toEqual(["ab", "c"]);

	vm.runInContext("flushPendingResultText()", context);
	expect(inserted.join("")).toBe("abcde");
});

it("shows a large file's full match count while its rows are held back", () => {
	const source = readFileSync(
		`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
		"utf8",
	);
	const between = (start, end) =>
		source.slice(source.indexOf(start), source.indexOf(end));
	const frames = [];
	const context = vm.createContext({
		filesSearched: [],
		fileNames: [],
		words: [],
		results: [],
		Tree: { fromJSON: (file) => file },
		resultOverview: { filesCount: 0, matchesCount: 0 },
		searchPatterns: { hold() {} },
		getSearchPattern() {},
		$resultOverview: {},
		searchResultText: () => "",
		MAX_HL_WORDS: 0,
		RESULT_LINES_AHEAD: 2000,
		pendingResultTexts: [],
		pendingResultFlush: 0,
		hasOutdatedHeaders: false,
		window: { requestAnimationFrame: (callback) => frames.push(callback) },
	});
	const container = document.createElement("div");
	document.body.append(container);
	const resultView = createSearchResultView(container, {
		getFileInfo: (line) => context.fileNames[context.results[line]?.file],
		getWords: () => [],
	});
	context.searchResult = resultView;
	vm.runInContext(
		between(
			"function appendSearchResult(data)",
			"function enqueueNativeSearchResults",
		) +
			between(
				"function groupMatchesForDisplay",
				"async function finishSearchTask",
			) +
			between("function appendSearchResultText(", "const TIMEOUT = Symbol"),
		context,
	);
	try {
		for (let batch = 0; batch < 20; batch++) {
			context.batch = {
				file: { name: "server.log", url: "server.log" },
				matches: Array.from({ length: 200 }, (_, index) => ({
					line: "match",
					position: { start: { row: batch * 200 + index, column: 0 } },
				})),
			};
			vm.runInContext("appendSearchResult(batch)", context);
			while (frames.length) frames.shift()();
		}
		expect(context.pendingResultTexts.length).toBeGreaterThan(0);
		expect(container.querySelector(".cm-fileCount").textContent).toBe("4000");
	} finally {
		resultView.view.destroy();
		container.remove();
	}
});

it("keeps the scroll position when results are added below the last row", () => {
	const container = document.createElement("div");
	document.body.append(container);
	const { view, insert } = createSearchResultView(container, {
		getFileInfo: () => ({}),
		getWords: () => [],
	});
	const snapshot = vi.spyOn(view, "scrollSnapshot");
	Object.defineProperties(view.scrollDOM, {
		scrollHeight: { value: 1000 },
		clientHeight: { value: 200 },
	});
	try {
		view.scrollDOM.scrollTop = 400;
		insert("a");
		expect(snapshot).not.toHaveBeenCalled();
		view.scrollDOM.scrollTop = 800;
		insert("\nb");
		expect(snapshot).toHaveBeenCalledOnce();
	} finally {
		view.destroy();
		container.remove();
	}
});
