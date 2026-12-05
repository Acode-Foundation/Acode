import "cm/supportedModes";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree } from "@lezer/highlight";
import { getModeForPath } from "cm/modelist";
import { describe, expect, it } from "vitest";

const sample = `proc add*(a: int): int =
  # line note
  let s = "hi \\" there" # trailing
  discard 0x1F + 2.5e3
  var ok = true
#[ block
  note ]#
let raw = """multi
line"""
`;

async function highlightedTexts(doc: string) {
	const { nim } = await import("cm/modes/nim");
	const state = EditorState.create({ doc, extensions: nim() });
	const tree = ensureSyntaxTree(state, doc.length, 5000);
	if (!tree) throw new Error("parse did not finish");
	const out: [string, string][] = [];
	highlightTree(
		tree,
		{ style: (tags) => tags.map(String).join(" ") },
		(from, to, tags) => {
			const text = doc.slice(from, to);
			if (text.trim()) out.push([tags, text]);
		},
	);
	return out;
}

function textsWith(highlights: [string, string][], tags: string) {
	return highlights.filter(([style]) => style === tags).map(([, text]) => text);
}

describe("Nim syntax highlighting", () => {
	it("selects the Nim mode for .nim files", () => {
		expect(getModeForPath("src/main.nim").caption).toBe("Nim");
	});

	it("colours keywords, types, numbers, strings and comments", async () => {
		const highlights = await highlightedTexts(sample);
		expect(textsWith(highlights, "keyword")).toEqual([
			"proc",
			"let",
			"discard",
			"var",
			"let",
		]);
		expect(textsWith(highlights, "typeName")).toEqual(["int", "int"]);
		expect(textsWith(highlights, "atom")).toEqual(["true"]);
		expect(textsWith(highlights, "number")).toEqual(["0x1F", "2.5e3"]);
		expect(textsWith(highlights, "string")).toEqual([
			'"hi \\" there"',
			'"""multi',
			'line"""',
		]);
		expect(textsWith(highlights, "comment")).toEqual([
			"# line note",
			"# trailing",
			"#[ block",
			"  note ]#",
		]);
	});
});
