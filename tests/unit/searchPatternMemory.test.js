// @vitest-environment happy-dom

import PatternHistory from "sidebarApps/searchInFiles/patternHistory";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

let context;

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	context = createPanel();
});

afterEach(() => vi.useRealTimers());

it("saves a search that is replaced without leaving the field", () => {
	search("(const|let) \\w+", { regExp: true });
	type("t");
	search("toast");

	expect(saved()).toEqual(["(const|let) \\w+"]);
	context.$search.el.dispatchEvent(new Event("blur"));
	expect(saved()).toEqual(["toast", "(const|let) \\w+"]);
	expect(context.searchPatterns.recent({ value: "" })[1].regExp).toBe(true);
});

it("saves the search as soon as the field is emptied", () => {
	search("alpha");
	type("");

	expect(saved()).toEqual(["alpha"]);
});

it("saves a search held-deleted before it found anything", () => {
	search("qqqq");
	for (const value of ["qqq", "qq", "q", ""]) type(value);

	expect(saved()).toEqual(["qqqq"]);
});

it("doesn't save an unfinished regex", () => {
	search("(const|", { regExp: true });
	type("");

	expect(saved()).toEqual([]);
});

it("doesn't save the steps of typing one pattern", () => {
	search("al");
	search("alpha");
	context.$search.el.dispatchEvent(new Event("blur"));

	expect(saved()).toEqual(["alpha"]);
});

it("doesn't save a pause between keys, however long the next one lasts", () => {
	search("oo", { stay: 1900 });
	type("oooo");
	vi.advanceTimersByTime(5000);
	for (const value of ["ooo", "oo", "o", ""]) type(value);

	expect(saved()).toEqual([]);
});

it("keeps the time when the same search runs again", () => {
	search("alpha", { stay: 1500 });
	vm.runInContext("searchAll()", context);
	vi.advanceTimersByTime(500);
	type("beta");

	expect(saved()).toEqual(["alpha"]);
});

it("saves the search that a picked pattern replaces", () => {
	search("alpha");
	context.pick({ value: "beta" });

	expect(saved()).toEqual(["alpha"]);
	expect(context.$search.el.value).toBe("beta");
});

it("doesn't save a replacement that was only typed", () => {
	context.$replace.el.value = "beta";
	context.$replace.el.dispatchEvent(new Event("blur"));
	document.dispatchEvent(new Event("appbackground"));

	expect(context.replacePatterns.recent({ value: "" })).toEqual([]);
});

function search(value, { regExp = false, stay = 2000 } = {}) {
	context.$regExp.el.checked = regExp;
	type(value);
	vm.runInContext("searchAll()", context);
	vi.advanceTimersByTime(stay);
}

function type(value) {
	context.$search.el.value = value;
	context.$search.el.dispatchEvent(new Event("input"));
}

function saved() {
	return context.searchPatterns.recent({ value: "" }).map(({ value }) => value);
}

function createPanel() {
	const checkbox = () => ({ el: { checked: false } });
	const panel = vm.createContext({
		document,
		store: {},
		$search: {
			el: document.createElement("textarea"),
			get value() {
				return this.el.value;
			},
		},
		$replace: { el: document.createElement("textarea") },
		$caseSensitive: checkbox(),
		$wholeWord: checkbox(),
		$regExp: checkbox(),
		getOptions: () => ({ regExp: panel.$regExp.el.checked }),
		searchPatterns: new PatternHistory("search"),
		replacePatterns: new PatternHistory("replace"),
		patternSuggestions: ($input, { onSelect }) => {
			if ($input === panel.$search.el) panel.pick = onSelect;
			return { hide() {} };
		},
		autosize: { update() {} },
		Sidebar: { on() {}, off() {} },
		onInput: vi.fn(),
		searchVersion: 0,
		searchResult: { removeGhostText() {} },
		toRegex: (search) => {
			try {
				return new RegExp(search);
			} catch {
				return null;
			}
		},
		// The search never gets to a result.
		waitForFileListIfReady: () => new Promise(() => {}),
	});
	vm.runInContext(
		[
			sliceBetween(
				"function setupPatternSuggestions()",
				"function onSearchOptionChange(",
			),
			sliceBetween(
				"async function searchAll(",
				"async function readSearchFileContent(",
			),
		].join("\n"),
		panel,
	);
	vm.runInContext("setupPatternSuggestions()", panel);
	return panel;
}

function sliceBetween(start, end) {
	return source.slice(source.indexOf(start), source.indexOf(end));
}
