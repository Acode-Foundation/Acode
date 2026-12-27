// @vitest-environment happy-dom

import { createSearchResultView } from "sidebarApps/searchInFiles/cmResultView";
import createIncrementalSearch, {
	pushInChunks,
} from "sidebarApps/searchInFiles/incrementalSearch";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
	class MockTree {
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
	}
	return {
		MockTree,
		listedFiles: {},
		folders: [],
		nativeSearch: false,
	};
});

vi.mock("lib/settings", () => ({
	default: { value: { defaultFileEncoding: "utf-8" } },
}));
vi.mock("utils/helpers", () => ({
	default: {
		getIconForFile: (name) => `icon-${name}`,
		isBinary: (file) => {
			const url = typeof file === "string" ? file : file?.url || "";
			return url.endsWith(".png");
		},
	},
}));
vi.mock("cm/editorUtils", () => ({ getDocText: (doc) => doc.text }));
vi.mock("lib/fileIndex", () => ({
	default: {
		supports: (url) =>
			env.nativeSearch && (/^file:/.test(url) || /^content:/.test(url)),
	},
}));
vi.mock("lib/fileList", () => ({
	default: (uri) =>
		typeof uri === "string" ? env.listedFiles[uri] || null : [],
	Tree: env.MockTree,
}));
vi.mock("lib/openFolder", () => ({ addedFolder: env.folders }));

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

describe("search in files incremental file edit", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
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

	it("re-searches native-eligible files with sdcard.workspaceSearch and preserves the per-file match cap", async () => {
		const sixMatches = Array.from(
			{ length: 6 },
			(_, idx) => `needle line ${idx}`,
		).join("\n");
		const fileContents = {
			"file:///big.js": sixMatches,
			"file:///other.js": "const other = needle;",
		};
		const openFiles = [
			{
				uri: "file:///big.js",
				name: "big.js",
				loaded: true,
				session: {
					doc: {
						get text() {
							return fileContents["file:///big.js"];
						},
					},
				},
			},
			{
				uri: "file:///other.js",
				name: "other.js",
				loaded: true,
				session: {
					doc: {
						get text() {
							return fileContents["file:///other.js"];
						},
					},
				},
			},
		];
		const harness = createIncrementalHarness({
			fileContents,
			openFiles,
			nativeSearch: true,
			maxMatchesPerFile: 3,
		});

		harness.seedFileResult(
			{ name: "big.js", url: "file:///big.js" },
			[
				makeMatch(0, "needle line 0"),
				makeMatch(1, "needle line 1"),
				makeMatch(2, "needle line 2"),
			],
			true,
		);
		harness.seedFileResult({ name: "other.js", url: "file:///other.js" }, [
			makeMatch(0, "const other = needle;"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///big.js"] = `${sixMatches}\nunrelated edit`;
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.workerRuns).toEqual([]);
		expect(harness.nativeSearchSpy).not.toHaveBeenCalled();
		expect(harness.nativeCalls).toHaveLength(1);
		expect(harness.nativeCalls[0].roots).toEqual([]);
		expect(harness.nativeCalls[0].files.map((file) => file.url)).toEqual([
			"file:///big.js",
		]);
		expect(harness.nativeCalls[0].overlays).toEqual({
			"file:///big.js": `${sixMatches}\nunrelated edit`,
		});
		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: 4,
		});
		expect(harness.getText()).toBe(
			"big.js\n\t1: needle line 0\n\t2: needle line 1\n\t3: needle line 2\n\t... result limit reached for this file\nother.js\n\t1: const other = needle;",
		);

		fileContents["file:///big.js"] = "needle line 0\nneedle line 1";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();

		expect(harness.context.resultOverview).toEqual({
			filesCount: 2,
			matchesCount: 3,
		});
		expect(harness.getText()).toBe(
			"big.js\n\t1: needle line 0\n\t2: needle line 1\nother.js\n\t1: const other = needle;",
		);
	});

	it("splits mixed native and non-native edited files across their respective engines", async () => {
		const fileContents = {
			"file:///local.js": "local needle",
			"sftp://remote.js": "remote needle",
		};
		const openFiles = [
			{
				uri: "file:///local.js",
				name: "local.js",
				loaded: true,
				session: {
					doc: {
						get text() {
							return fileContents["file:///local.js"];
						},
					},
				},
			},
			{ uri: "sftp://remote.js", name: "remote.js" },
		];
		const harness = createIncrementalHarness({
			fileContents,
			openFiles,
			nativeSearch: true,
		});

		harness.seedFileResult({ name: "local.js", url: "file:///local.js" }, [
			makeMatch(0, "local needle"),
		]);
		harness.seedFileResult({ name: "remote.js", url: "sftp://remote.js" }, [
			makeMatch(0, "remote needle"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///local.js"] = "local needle updated";
		fileContents["sftp://remote.js"] = "remote needle updated";
		harness.triggerContentChanged(openFiles[0]);
		harness.triggerContentChanged(openFiles[1]);
		await vi.advanceTimersByTimeAsync(300);
		await Promise.resolve();
		await Promise.resolve();

		expect(harness.nativeCalls).toHaveLength(1);
		expect(harness.nativeCalls[0].files.map((file) => file.url)).toEqual([
			"file:///local.js",
		]);
		expect(harness.workerRuns).toEqual([["sftp://remote.js"]]);
		expect(harness.getText()).toBe(
			"local.js\n\t1: local needle updated\nremote.js\n\t1: remote needle updated",
		);
	});

	it("cancels an in-flight native incremental search on a subsequent edit and ignores stale events", async () => {
		const fileContents = {
			"file:///local.js": "first needle",
		};
		const openFiles = [
			{
				uri: "file:///local.js",
				name: "local.js",
				loaded: true,
				session: {
					doc: {
						get text() {
							return fileContents["file:///local.js"];
						},
					},
				},
			},
		];
		const callbacks = [];
		const harness = createIncrementalHarness({
			fileContents,
			openFiles,
			nativeSearch: true,
			nativeHandler(params, onEvent) {
				callbacks.push({ params, onEvent });
			},
		});

		harness.seedFileResult({ name: "local.js", url: "file:///local.js" }, [
			makeMatch(0, "first needle"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///local.js"] = "stale needle";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		expect(callbacks).toHaveLength(1);

		fileContents["file:///local.js"] = "final needle";
		harness.triggerContentChanged(openFiles[0]);
		expect(harness.sdcard.workspaceCancel).toHaveBeenCalledWith(
			callbacks[0].params.id,
		);

		callbacks[0].onEvent({
			id: callbacks[0].params.id,
			type: "search-results",
			data: [
				{
					file: { name: "local.js", url: "file:///local.js" },
					matches: [makeMatch(0, "stale needle")],
					limited: false,
				},
			],
		});
		callbacks[0].onEvent({
			id: callbacks[0].params.id,
			type: "done-searching",
		});
		expect(harness.getText()).toBe("local.js\n\t1: first needle");

		await vi.advanceTimersByTimeAsync(300);
		expect(callbacks).toHaveLength(2);
		callbacks[1].onEvent({
			id: callbacks[1].params.id,
			type: "search-results",
			data: [
				{
					file: { name: "local.js", url: "file:///local.js" },
					matches: [makeMatch(0, "final needle")],
					limited: false,
				},
			],
		});
		callbacks[1].onEvent({
			id: callbacks[1].params.id,
			type: "done-searching",
		});

		expect(harness.getText()).toBe("local.js\n\t1: final needle");
	});

	it("preserves existing results when native incremental search emits an error", async () => {
		const fileContents = {
			"file:///local.js": "initial needle",
		};
		const openFiles = [
			{
				uri: "file:///local.js",
				name: "local.js",
				loaded: true,
				session: {
					doc: {
						get text() {
							return fileContents["file:///local.js"];
						},
					},
				},
			},
		];
		const harness = createIncrementalHarness({
			fileContents,
			openFiles,
			nativeSearch: true,
			nativeHandler(params, onEvent) {
				onEvent({
					id: params.id,
					type: "error",
					error: "disk read error",
				});
			},
		});

		harness.seedFileResult({ name: "local.js", url: "file:///local.js" }, [
			makeMatch(0, "initial needle"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		fileContents["file:///local.js"] = "edited needle";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);

		expect(harness.context.$error.value).toBe("disk read error");
		expect(harness.getText()).toBe("local.js\n\t1: initial needle");
	});

	it("clears its own error after a later incremental search succeeds", async () => {
		const fileContents = { "file:///a.js": "a needle" };
		const openFiles = [{ uri: "file:///a.js", name: "a.js" }];
		const harness = createIncrementalHarness({ fileContents, openFiles });
		harness.seedFileResult({ name: "a.js", url: "file:///a.js" }, [
			makeMatch(0, "a needle"),
		]);
		await vi.advanceTimersByTimeAsync(20);

		const failingWorker = vi.fn(function FailingWorker() {
			const worker = {
				postMessage() {
					queueMicrotask(() => worker.onerror({ message: "worker crashed" }));
				},
				terminate: vi.fn(),
			};
			return worker;
		});
		vi.stubGlobal("Worker", failingWorker);
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		expect(harness.context.$error.value).toBe("worker crashed");

		vi.stubGlobal("Worker", function MockWorker() {
			return createMockWorker(fileContents, harness.workerRuns);
		});
		fileContents["file:///a.js"] = "a needle\nanother needle";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		expect(harness.context.$error.value).toBe("");
		expect(harness.getText()).toBe("a.js\n\t1: a needle\n\t2: another needle");

		harness.context.$error.value = "Project scan is still running";
		harness.triggerContentChanged(openFiles[0]);
		await vi.advanceTimersByTimeAsync(300);
		expect(harness.context.$error.value).toBe("Project scan is still running");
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
	nativeSearch = false,
	nativeHandler = null,
	maxMatchesPerFile = 5000,
} = {}) {
	vi.useFakeTimers();

	let text = "";
	let ghostText = null;
	let container = null;
	let resultView = null;
	const workerRuns = [];
	const nativeCalls = [];
	const cancelledNativeIds = new Set();
	const dirtyMarks = [];
	const fullSearchSpy = vi.fn();
	const nativeSearchSpy = vi.fn();
	const sendMessageSpy = vi.fn();
	const sdcard = nativeSearch
		? {
				workspaceSearch: vi.fn((params, onEvent, onError) => {
					nativeCalls.push(params);
					if (nativeHandler) {
						nativeHandler(params, onEvent, onError, cancelledNativeIds);
						return;
					}
					queueMicrotask(() => {
						if (cancelledNativeIds.has(params.id)) return;
						for (const file of params.files) {
							const content =
								params.overlays?.[file.url] ?? fileContents[file.url] ?? "";
							const { matches, limited } = findMatches(
								content,
								new RegExp(query, params.options?.caseSensitive ? "gm" : "gim"),
								maxMatchesPerFile,
							);
							if (matches.length) {
								onEvent({
									id: params.id,
									type: "search-results",
									data: [{ file, matches, limited }],
								});
							}
						}
						onEvent({ id: params.id, type: "done-searching" });
					});
				}),
				workspaceCancel: vi.fn((id) => {
					cancelledNativeIds.add(id);
				}),
			}
		: undefined;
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

	env.listedFiles = listedFiles;
	env.folders.splice(0, env.folders.length, ...folders);
	env.nativeSearch = nativeSearch;
	vi.stubGlobal("sdcard", sdcard);
	vi.stubGlobal("editorManager", {
		files: openFiles,
		getFile: (uri) => openFiles.find((file) => file.uri === uri) || null,
	});
	vi.stubGlobal("Worker", function MockWorker() {
		return createMockWorker(fileContents, workerRuns);
	});

	const context = vm.createContext({
		createIncrementalSearch,
		pushInChunks,
		filesSearched: [],
		fileNames: [],
		words: [],
		results: [],
		MAX_HL_WORDS: 400,
		ROW_SPLICE_CHUNK_SIZE: 10000,
		searchVersion: 1,
		searchPatterns: { hold() {} },
		getSearchPattern() {},
		searching,
		replacing,
		activeSearchTasks: 0,
		activeReplaceTasks: 0,
		nativeSearchId: null,
		currentSearchRegex: query ? new RegExp(query, "gm") : null,
		pendingResultTexts: [],
		RESULT_LINES_AHEAD: 2000,
		pendingResultFlush: 0,
		hasOutdatedHeaders: false,
		pendingDiscoveryVersion: null,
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
		Tree: env.MockTree,
		helpers: {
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
			linesBelowViewport: 0,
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
			"const incrementalSearch = createIncrementalSearch(",
			"addEventListener($regExp",
		),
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
		nativeCalls,
		sdcard,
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

function createMockWorker(fileContents, workerRuns) {
	const worker = {
		onmessage: null,
		onerror: null,
		postMessage(message) {
			if (message.action !== "search-files") return;
			workerRuns.push(message.data.files.map((file) => file.url));
			queueMicrotask(async () => {
				for (const file of message.data.files) {
					const { matches } = findMatches(
						fileContents[file.url] ?? "",
						new RegExp(message.data.search.source, message.data.search.flags),
						Number.POSITIVE_INFINITY,
					);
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
		},
		terminate: vi.fn(),
	};
	return worker;
}

function findMatches(content, regex, maxMatches) {
	const matches = [];
	let limited = false;
	const lines = content.split("\n");
	for (let row = 0; row < lines.length && !limited; row += 1) {
		regex.lastIndex = 0;
		let match = regex.exec(lines[row]);
		while (match) {
			if (matches.length >= maxMatches) {
				limited = true;
				break;
			}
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
			match = regex.exec(lines[row]);
		}
	}
	return { matches, limited };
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
