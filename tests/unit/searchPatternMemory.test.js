// @vitest-environment happy-dom

import PatternHistory from "sidebarApps/searchInFiles/patternHistory";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, expect, it, vi } from "vitest";

const source = readFileSync(
	`${process.cwd()}/src/sidebarApps/searchInFiles/index.js`,
	"utf8",
);

let context;

beforeEach(() => {
	localStorage.clear();
	context = createPanel();
});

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

it("doesn't save the steps of typing one pattern", () => {
	search("al");
	search("alpha");
	context.$search.el.dispatchEvent(new Event("blur"));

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
	document.dispatchEvent(new Event("pause"));

	expect(context.replacePatterns.recent({ value: "" })).toEqual([]);
});

function search(value, { regExp = false } = {}) {
	context.$regExp.el.checked = regExp;
	type(value);
	vm.runInContext("searchPatterns.hold(getSearchPattern())", context);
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
		$search: { el: document.createElement("textarea") },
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
	});
	vm.runInContext(
		source.slice(
			source.indexOf("function setupPatternSuggestions()"),
			source.indexOf("function onSearchOptionChange("),
		),
		panel,
	);
	vm.runInContext("setupPatternSuggestions()", panel);
	return panel;
}
