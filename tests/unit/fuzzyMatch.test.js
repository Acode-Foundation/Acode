import rankMatches, { matchWord } from "utils/fuzzyMatch";
import { describe, expect, it } from "vitest";

const rank = (query, texts) => rankMatches(query, texts, (text) => [text]);

describe("rankMatches", () => {
	it("keeps every item in order without a query", () => {
		expect(rank("  ", ["b", "a"])).toEqual(["b", "a"]);
	});

	it("matches words that are apart or in another order", () => {
		const commands = ["Save current file", "Save all changes"];

		expect(rank("save file", commands)).toEqual(["Save current file"]);
		expect(rank("file save", commands)).toEqual(["Save current file"]);
	});

	it("matches skipped letters and the starts of words", () => {
		expect(rank("sve", ["Save", "Close"])).toEqual(["Save"]);
		expect(rank("ocp", ["Open command palette", "Copy"])).toEqual([
			"Open command palette",
		]);
		expect(rank("fi", ["fileIndex.js", "Gulp"])).toEqual(["fileIndex.js"]);
	});

	it("leaves out texts that only have the letters far apart", () => {
		expect(rank("save", ["Select a previous line"])).toEqual([]);
		expect(rank("sve", ["canvasxve"])).toEqual([]);
		expect(rank("sf", ["Show all the matching files"])).toEqual([]);
	});

	it("lists whole words before starts, middles and skipped letters", () => {
		expect(rank("tab", ["Tuba", "Stable", "Table", "Close tab"])).toEqual([
			"Close tab",
			"Table",
			"Stable",
		]);
		expect(rank("open", ["Output end", "Reopen", "Open"])).toEqual([
			"Open",
			"Reopen",
			"Output end",
		]);
	});

	it("keeps the order of equally good matches", () => {
		expect(rank("save", ["Save b", "Save a"])).toEqual(["Save b", "Save a"]);
	});

	it("prefers the first field", () => {
		const files = [
			["index.js", "app/main/index.js"],
			["main.js", "app/src/main.js"],
		];

		expect(rankMatches("main", files, (file) => file)).toEqual([
			files[1],
			files[0],
		]);
		expect(rankMatches("app index", files, (file) => file)).toEqual([files[0]]);
	});

	it("finds texts with letters that lower case to two characters", () => {
		expect(rank("dosya", ["Dosya İndir"])).toEqual(["Dosya İndir"]);
		expect(rank("indir", ["Dosya İndir"])).toEqual(["Dosya İndir"]);
		expect(rank("İNDİR", ["Dosya İndir"])).toEqual(["Dosya İndir"]);
	});

	it("treats special characters as text", () => {
		expect(rank("c++ (", ["C++ (cpp)", "C"])).toEqual(["C++ (cpp)"]);
	});
});

describe("matchWord", () => {
	it("tells which characters match", () => {
		expect(matchWord("fi", ["myFileIndex"]).positions).toEqual([2, 3]);
		expect(matchWord("find", ["FileIndex"]).positions).toEqual([0, 4, 5, 6]);
	});

	it("fits the original text when lower case is longer", () => {
		expect(matchWord("x", ["İx"]).positions).toEqual([1]);
	});

	it("marks both halves of an emoji", () => {
		expect(matchWord("🚀", ["a 🚀"]).positions).toEqual([2, 3]);
		expect(matchWord("ab", ["🚀 a_b"]).positions).toEqual([3, 5]);
		expect(matchWord("🚀b", ["🚀 b"])).toBe(null);
	});

	it("marks the best of several matches", () => {
		expect(matchWord("tab", ["stable tab"]).positions).toEqual([7, 8, 9]);
	});
});
