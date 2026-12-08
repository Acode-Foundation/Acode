import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { javascriptSupport } from "cm/modes/javascript";
import { insertNewlineContinueComment } from "cm/modes/jsdoc/continueComment";
import { describe, expect, it } from "vitest";

/** Presses Enter at each `|` in `doc`; returns the result with cursors as `|`, or null when not handled. */
function enter(doc: string, typescript = false): string | null {
	const parts = doc.split("|");
	const text = parts.join("");
	const cursors: number[] = [];
	let pos = 0;
	for (const part of parts.slice(0, -1)) {
		pos += part.length;
		cursors.push(pos);
	}
	let state = EditorState.create({
		doc: text,
		selection: EditorSelection.create(
			cursors.map((pos) => EditorSelection.cursor(pos)),
		),
		extensions: [
			EditorState.allowMultipleSelections.of(true),
			javascriptSupport({ typescript }),
		],
	});
	ensureSyntaxTree(state, text.length, 5000);
	let handled = false;
	insertNewlineContinueComment({
		state,
		dispatch: (tr) => {
			handled = true;
			state = tr.state;
		},
	} as never);
	if (!handled) return null;
	let out = state.doc.toString();
	const heads = state.selection.ranges.map((r) => r.head).sort((a, b) => b - a);
	for (const head of heads) out = `${out.slice(0, head)}|${out.slice(head)}`;
	return out;
}

describe("JSDoc Enter continuation", () => {
	it("continues a ` * ` line", () => {
		expect(enter("/**\n * Adds|\n */")).toBe("/**\n * Adds\n * |\n */");
	});

	it("keeps indentation and tabs", () => {
		expect(enter("\t/**\n\t * a|\n\t */")).toBe("\t/**\n\t * a\n\t * |\n\t */");
	});

	it("splits text and drops the spaces around the break", () => {
		expect(enter("/**\n * foo | bar\n */")).toBe("/**\n * foo\n * |bar\n */");
	});

	it("trims the trailing space of an empty ` * ` line", () => {
		expect(enter("/**\n * |\n */")).toBe("/**\n *\n * |\n */");
	});

	it("opens and closes an unclosed `/**`", () => {
		expect(enter("/**|")).toBe("/**\n * |\n */");
		expect(enter("  /**|\n  function a() {}")).toBe(
			"  /**\n   * |\n   */\n  function a() {}",
		);
	});

	it("closes a `/**` that swallowed the next comment", () => {
		expect(enter("/**|\nfunction a() {}\n/** b */\nfunction b() {}")).toBe(
			"/**\n * |\n */\nfunction a() {}\n/** b */\nfunction b() {}",
		);
	});

	it("closes a `/**` typed right above another doc comment", () => {
		expect(enter("/**|\n/** b */\nfunction b() {}")).toBe(
			"/**\n * |\n */\n/** b */\nfunction b() {}",
		);
	});

	it("closes a `/**` that swallowed a comment after code", () => {
		expect(enter("/**|\nconst a = 1; /* note */\nconst b = 2;")).toBe(
			"/**\n * |\n */\nconst a = 1; /* note */\nconst b = 2;",
		);
		expect(enter("/**|\nfoo();\n/*\n * x\n */")).toBe(
			"/**\n * |\n */\nfoo();\n/*\n * x\n */",
		);
	});

	it("does not add a closer to a closed comment", () => {
		expect(enter("/**|\n * a\n */")).toBe("/**\n * |\n * a\n */");
		expect(enter("/**|\n * Matches /* in text.\n */")).toBe(
			"/**\n * |\n * Matches /* in text.\n */",
		);
		expect(enter("/**|\n  No stars here.\n */")).toBe(
			"/**\n * |\n  No stars here.\n */",
		);
		expect(enter("/**| a */\nfunction a() {}\n/** b */")).toBe(
			"/**\n * |a */\nfunction a() {}\n/** b */",
		);
	});

	it("moves a same-line `*/` to its own line", () => {
		expect(enter("/** |*/")).toBe("/**\n * |\n */");
		expect(enter("/** a |*/")).toBe("/** a\n * |\n */");
	});

	it("continues ` * ` lines of plain block comments", () => {
		expect(enter("/*\n * a|\n */")).toBe("/*\n * a\n * |\n */");
	});

	it("works in TypeScript and with several cursors", () => {
		expect(enter("/**\n * a|\n * b|\n */", true)).toBe(
			"/**\n * a\n * |\n * b\n * |\n */",
		);
	});

	it.each([
		["outside comments", "const a = 1;|"],
		["after the closer", "/**\n * a\n */|"],
		["on a plain `/*` opener", "/*|\n */"],
		["inside `/**` itself", "/*|*\n */"],
		["on a comment line without a star", "/**\n  a|\n */"],
		["before the star", "/**\n |* a\n */"],
		["in a string", 'const s = "/** |";'],
		["in a line comment", "// * a|"],
		["when one cursor is outside", "/**\n * a|\n */\nx|"],
	])("leaves Enter to the default %s", (_name, doc) => {
		expect(enter(doc)).toBeNull();
	});
});
