import { defaultHighlightStyle, ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree } from "@lezer/highlight";
import { getMode } from "cm/modelist";
import { describe, expect, it } from "vitest";
import "cm/supportedModes";

async function highlightNim(doc) {
	const loadNim = getMode("nim")?.getExtension();
	expect(loadNim).toEqual(expect.any(Function));
	const extension = await loadNim();
	const state = EditorState.create({ doc, extensions: [extension] });
	const tree = ensureSyntaxTree(state, state.doc.length, 50);
	const tokens = [];
	highlightTree(tree, defaultHighlightStyle, (from, to, className) => {
		tokens.push({ text: state.sliceDoc(from, to), className });
	});
	return { tokens };
}

describe("Nim mode", () => {
	it("keeps quoted braces inside pragmas", async () => {
		const pragma = '{.emit: "if (x) { run(); }".}';
		const { tokens } = await highlightNim(`${pragma}\n`);

		expect(tokens.some(({ text }) => text === pragma)).toBe(true);
	});

	it("keeps adjacent block and line comments highlighted", async () => {
		const source = "#[ note ]## remaining comment";
		const { tokens } = await highlightNim(source);

		expect(tokens.some(({ text }) => text === source)).toBe(true);
	});

	it("keeps prefixed triple-quoted strings highlighted across lines", async () => {
		const { tokens } = await highlightNim(
			'r"""first\nsecond\n"""\necho "done"',
		);
		const plainString = tokens.find(({ text }) => text === '"done"');

		expect(plainString).toBeTruthy();
		expect(
			tokens.some(
				({ text, className }) =>
					text === "second" && className === plainString.className,
			),
		).toBe(true);
	});
});
