// @vitest-environment happy-dom

import patternSuggestions from "sidebarApps/searchInFiles/patternSuggestions";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("handlers/keyboard", () => ({
	default: { on: vi.fn(), off: vi.fn() },
}));
vi.mock("lib/actionStack", () => ({
	default: { push: vi.fn(), remove: vi.fn() },
}));

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

let panel;

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("strings", {});
	document.body.innerHTML = "";
	panel = createPanel();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("searches while typing by default", () => {
	type("alpha");
	vi.advanceTimersByTime(500);

	expect(panel.searchAll).toHaveBeenCalledOnce();
	expect(press("Enter").defaultPrevented).toBe(false);
	expect(panel.searchAll).toHaveBeenCalledOnce();
	expect(panel.$search.el.enterKeyHint).toBe("");
});

it("waits for Enter when searching while typing is off", () => {
	setSearchOnType(false);
	type("alpha");
	vi.advanceTimersByTime(5000);
	expect(panel.searchAll).not.toHaveBeenCalled();

	expect(press("Enter").defaultPrevented).toBe(true);
	expect(panel.searchAll).toHaveBeenCalledOnce();
	vi.advanceTimersByTime(5000);
	expect(panel.searchAll).toHaveBeenCalledOnce();
	expect(panel.$search.el.enterKeyHint).toBe("search");
});

it("drops the old results so that they aren't replaced by unconfirmed text", () => {
	setSearchOnType(false);
	type("alpha");
	press("Enter");
	panel.filesSearched.push({ url: "file:///a.js" });
	type("alpha1");

	expect(panel.filesSearched).toEqual([]);
});

it("doesn't run a search that was waiting when the text changed", () => {
	setSearchOnType(false);
	panel.$search.el.value = "alpha";
	panel.onInput(new Event("change"));
	vi.advanceTimersByTime(300);
	type("alpha1");
	vi.advanceTimersByTime(5000);

	expect(panel.searchAll).not.toHaveBeenCalled();
});

it("keeps Shift+Enter and text being composed", () => {
	setSearchOnType(false);
	type("alpha");

	expect(press("Enter", { shiftKey: true }).defaultPrevented).toBe(false);
	expect(press("Enter", { isComposing: true }).defaultPrevented).toBe(false);
	expect(panel.searchAll).not.toHaveBeenCalled();
});

it("picks the active suggestion with Enter instead of searching the text", () => {
	setSearchOnType(false);
	type("al");
	press("ArrowDown");
	press("Enter");

	expect(panel.onSelect).toHaveBeenCalledExactlyOnceWith({ value: "alpha" });
	expect(panel.searchAll).not.toHaveBeenCalled();
});

function setSearchOnType(value) {
	panel.settings.value.searchInFilesOnType = value;
	for (const listener of panel.listeners) listener(value);
}

function type(value) {
	panel.$search.el.value = value;
	panel.$search.el.dispatchEvent(new Event("input"));
}

function press(key, options) {
	const event = new KeyboardEvent("keydown", {
		key,
		cancelable: true,
		...options,
	});
	panel.$search.el.dispatchEvent(event);
	return event;
}

function createPanel() {
	const input = (name) => {
		const row = document.createElement("div");
		row.append(document.createElement(name));
		document.body.append(row);
		return {
			el: row.firstChild,
			get value() {
				return this.el.value;
			},
		};
	};
	const listeners = [];
	const onSelect = vi.fn();
	const context = vm.createContext({
		listeners,
		onSelect,
		settings: {
			value: { searchInFilesOnType: true },
			on: (_event, listener) => listeners.push(listener),
			off: vi.fn(),
		},
		strings: { "searching...": "searching" },
		helpers: {
			debounce(callback, wait) {
				let timer;
				return (...args) => {
					clearTimeout(timer);
					timer = setTimeout(() => callback(...args), wait);
				};
			},
		},
		store: {},
		$search: input("textarea"),
		$include: input("input"),
		$exclude: input("input"),
		$caseSensitive: {},
		$wholeWord: {},
		$regExp: {},
		$useIndex: {},
		$indexStatus: {},
		$error: {},
		$progress: {},
		$resultHeader: document.createElement("div"),
		searchResult: {
			setValue: vi.fn(),
			setGhostText: vi.fn(),
			removeGhostText: vi.fn(),
		},
		incrementalSearch: { cancel: vi.fn() },
		resultOverview: { reset: vi.fn() },
		replacing: false,
		searchVersion: 0,
		results: [],
		words: [],
		fileNames: [],
		filesSearched: [],
		searchAll: vi.fn(),
		terminateWorker: vi.fn(),
		cancelNativeSearch: vi.fn(),
		resetResultScroll: vi.fn(),
		clearPendingResultText: vi.fn(),
		clearNativeResultQueue: vi.fn(),
		removeEvents: vi.fn(),
	});
	vm.runInContext(
		[
			sliceBetween("const debounceSearch", "let showReplace"),
			sliceBetween(
				"function setupSearchOnEnter()",
				"function releaseSearchPattern()",
			),
			sliceBetween("function onInput(", "async function searchAll("),
		].join("\n"),
		context,
	);
	context.$search.el.addEventListener("input", context.onInput);
	const alpha = { value: "alpha" };
	patternSuggestions(context.$search.el, {
		history: { recent: () => [alpha], match: () => [alpha] },
		getCurrent: () => ({ value: context.$search.el.value }),
		onSelect,
	});
	vm.runInContext("setupSearchOnEnter()", context);
	return context;
}

function sliceBetween(start, end) {
	return source.slice(source.indexOf(start), source.indexOf(end));
}
