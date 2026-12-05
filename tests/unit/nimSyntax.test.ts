import { describe, expect, it } from "vitest";
import { nim } from "../../src/cm/modes/nim";

describe("Nim syntax mode", () => {
	it("keeps raw and generalized string contents inside the string token", () => {
		const parser = nim().language.parser;
		const tree = parser.parse(
			'let path = r"C:\\" # note\nlet pattern = re"[a-z]+" # end',
		);
		expect(tree.toString()).toBe(
			"Document(keyword,operator,string,comment,keyword,operator,string,comment)",
		);
	});

	it("recognizes multiline documentation comments", () => {
		const parser = nim().language.parser;
		const tree = parser.parse(
			"##[ docs\nlet thisIsComment = true\n]##\nlet code = true",
		);
		expect(tree.toString()).toBe(
			"Document(comment,comment,comment,keyword,operator,atom)",
		);
	});
});
