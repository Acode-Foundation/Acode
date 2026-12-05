import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, it, vi } from "vitest";

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

it("terminates an unfinished worker and uses a fresh worker for the next search", () => {
	const { context, startSearch, workerInstances } = setup();

	vm.runInContext("onInput()", context);
	startSearch();
	const firstWorker = workerInstances[0];
	expect(firstWorker.messages).toHaveLength(1);

	context.$search.value = "second";
	vm.runInContext("onInput()", context);
	startSearch();
	const secondWorker = workerInstances[1];

	expect(firstWorker.terminated).toBe(true);
	expect(workerInstances).toHaveLength(2);
	expect(secondWorker).not.toBe(firstWorker);
	expect(secondWorker.terminated).toBe(false);
	expect(secondWorker.searchVersion).toBe(2);
	expect(secondWorker.messages[0].action).toBe("search-files");
});

function setup() {
	const workerInstances = [];
	const context = vm.createContext({
		SEARCH_WORKER_COUNT: 1,
		setTimeout,
		clearTimeout,
		workers: [],
		Worker: FakeWorker,
		getWorker: () => new FakeWorker(workerInstances),
		onWorkerMessage: vi.fn(),
		onErrorMessage: vi.fn(),
		filesForSearch: [
			{
				toJSON: () => ({ url: "file:///workspace/a.js", path: "a.js" }),
			},
		],
		searchRegex: /needle/g,
		searchVersion: 0,
		searching: false,
		replacing: false,
		activeSearchTasks: 0,
		activeReplaceTasks: 0,
		newFiles: 0,
		$error: {},
		results: [],
		words: [],
		fileNames: [],
		currentSearchRegex: null,
		$progress: {},
		filesSearched: [],
		resultOverview: { reset: vi.fn() },
		resetResultScroll: vi.fn(),
		clearPendingResultText: vi.fn(),
		clearNativeResultQueue: vi.fn(),
		cancelNativeSearch: vi.fn(),
		removeEvents: vi.fn(),
		$resultHeader: { classList: { toggle: vi.fn() } },
		$indexStatus: {},
		$search: { value: "first" },
		$caseSensitive: { el: {} },
		$wholeWord: { el: {} },
		$regExp: { el: {} },
		$useIndex: { el: {} },
		$exclude: { el: {} },
		$include: { el: {} },
		searchResult: {
			setValue: vi.fn(),
			setGhostText: vi.fn(),
			removeGhostText: vi.fn(),
		},
		strings: { "searching...": "searching" },
		debounceSearch: vi.fn(),
	});
	vm.runInContext(
		extract("function terminateWorker(", "function getWorker(") +
			extract("function sendMessage(", "function onErrorMessage(") +
			extract("function onInput(e)", "async function searchAll()"),
		context,
	);
	return {
		context,
		workerInstances,
		startSearch() {
			vm.runInContext(
				'sendMessage("search-files", filesForSearch, searchRegex, {})',
				context,
			);
		},
	};
}

function extract(start, end) {
	const offset = source.indexOf(start);
	return source.slice(offset, source.indexOf(end, offset));
}

class FakeWorker {
	constructor(instances) {
		instances.push(this);
		this.messages = [];
		this.terminated = false;
	}

	postMessage(message) {
		this.messages.push(message);
	}

	terminate() {
		this.terminated = true;
	}
}
