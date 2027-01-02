import type { TextDocument } from "vscode-languageserver-textdocument";
import {
	DiagnosticSeverity,
	SymbolKind,
	type Diagnostic,
	type DocumentSymbol,
	type Position,
} from "vscode-languageserver-types";
import {
	getTextDocument,
	METHOD_NOT_HANDLED,
	startWorkerServer,
} from "./protocol";

const KEYWORDS = new Set([
	"let", "show", "if", "else", "while", "for", "in", "function", "return",
	"break", "continue", "try", "catch", "import", "class", "public", "private",
	"protected", "static", "interface", "abstract", "implements", "enum", "switch",
	"case", "default", "super", "new",
]);
const BUILTINS = new Set([
	"input", "to_number", "to_string", "length", "push", "pop", "map", "get",
	"set", "keys", "values", "read_file", "write_file", "append_file", "file_exists",
	"split", "join", "abs", "sqrt", "pow", "floor", "ceil", "round", "min", "max",
	"gui_window", "gui_text", "gui_label", "gui_button", "gui_input", "gui_style",
	"gui_layout", "gui_value", "gui_event", "gui_show", "gui_on_click",
]);

interface SymbolInfo {
	name: string;
	kind: string;
	from: number;
	to: number;
	params: string;
}

function offsetAt(text: string, position: Position): number {
	const lines = text.split("\n");
	let offset = 0;
	for (let i = 0; i < Math.min(position.line, lines.length); i++) offset += lines[i].length + 1;
	return Math.min(text.length, offset + position.character);
}

function positionAt(text: string, offset: number): Position {
	const lines = text.slice(0, offset).split("\n");
	return { line: lines.length - 1, character: lines[lines.length - 1].length };
}

function symbols(text: string): SymbolInfo[] {
	const result: SymbolInfo[] = [];
	const pattern = /\b(function|class|enum|interface|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\([^\n)]*\))?/g;
	for (const match of text.matchAll(pattern)) {
		const name = match[2];
		const from = (match.index ?? 0) + match[0].indexOf(name);
		result.push({ name, kind: match[1], from, to: from + name.length, params: match[3] ?? "" });
	}
	return result;
}

function validate(document: TextDocument): Diagnostic[] {
	const text = document.getText();
	const diagnostics: Diagnostic[] = [];
	const stack: Array<{ char: string; offset: number }> = [];
	let quote = "";
	let quoteStart = 0;
	let escaped = false;
	let comment = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === "\n") { comment = false; continue; }
		if (comment) continue;
		if (quote) {
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === quote) quote = "";
			continue;
		}
		if (char === "#") { comment = true; continue; }
		if (char === "\"" || char === "'") { quote = char; quoteStart = i; continue; }
		if ("([{".includes(char)) stack.push({ char, offset: i });
		else if (")]}".includes(char)) {
			const expected: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
			const top = stack.pop();
			if (!top || top.char !== expected[char]) {
				const start = positionAt(text, i);
				diagnostics.push({ severity: DiagnosticSeverity.Error, source: "BAL", message: `Unexpected '${char}' or mismatched closing delimiter.`, range: { start, end: { ...start, character: start.character + 1 } } });
			}
		}
	}
	if (quote) {
		const start = positionAt(text, quoteStart);
		diagnostics.push({ severity: DiagnosticSeverity.Error, source: "BAL", message: "Unterminated string literal.", range: { start, end: positionAt(text, text.length) } });
	}
	for (const item of stack) {
		const start = positionAt(text, item.offset);
		diagnostics.push({ severity: DiagnosticSeverity.Error, source: "BAL", message: `Unclosed '${item.char}' delimiter.`, range: { start, end: { ...start, character: start.character + 1 } } });
	}
	return diagnostics;
}

function wordAt(text: string, position: Position) {
	const offset = offsetAt(text, position);
	let from = offset;
	let to = offset;
	while (from > 0 && /[A-Za-z0-9_]/.test(text[from - 1])) from--;
	while (to < text.length && /[A-Za-z0-9_]/.test(text[to])) to++;
	return { word: text.slice(from, to), from, to };
}

startWorkerServer(({ documents }) => ({
	capabilities: {
		textDocumentSync: 1,
		completionProvider: { resolveProvider: false, triggerCharacters: ["."] },
		hoverProvider: true,
		definitionProvider: true,
		documentSymbolProvider: true,
		signatureHelpProvider: { triggerCharacters: ["(", ","] },
	},
	validate,
	request(method, params) {
		const document = getTextDocument(documents, params);
		if (!document) return null;
		const request = params as { position?: Position };
		const position = request.position ?? { line: 0, character: 0 };
		const text = document.getText();
		const declared = symbols(text);
		switch (method) {
			case "textDocument/completion": {
				const items = [
					...[...KEYWORDS].map((label) => ({ label, kind: 14, detail: "BAL keyword" })),
					...[...BUILTINS].map((label) => ({ label, kind: 3, detail: "BAL built-in function", insertText: `${label}($0)`, insertTextFormat: 2 })),
					...declared.map((item) => ({ label: item.name, kind: item.kind === "function" ? 3 : 6, detail: `Declared ${item.kind} in this file` })),
				];
				const seen = new Set<string>();
				return items.filter((item) => { if (seen.has(item.label)) return false; seen.add(item.label); return true; });
			}
			case "textDocument/hover": {
				const { word } = wordAt(text, position);
				if (KEYWORDS.has(word)) return { contents: { kind: "markdown", value: `**${word}** — BA LANGUAGE keyword.` } };
				if (BUILTINS.has(word)) return { contents: { kind: "markdown", value: `**${word}()** — built-in BA LANGUAGE function.` } };
				const item = declared.find((entry) => entry.name === word);
				return item ? { contents: { kind: "markdown", value: `**${item.name}** — declared ${item.kind}${item.params ? ` ${item.params}` : ""} in this file.` } } : null;
			}
			case "textDocument/definition": {
				const { word } = wordAt(text, position);
				const item = declared.find((entry) => entry.name === word);
				if (!item) return [];
				return [{ uri: document.uri, range: { start: positionAt(text, item.from), end: positionAt(text, item.to) } }];
			}
			case "textDocument/documentSymbol": {
				const kinds: Record<string, SymbolKind> = {
					function: SymbolKind.Function,
					class: SymbolKind.Class,
					enum: SymbolKind.Enum,
					interface: SymbolKind.Interface,
					let: SymbolKind.Variable,
				};
				return declared.map((item): DocumentSymbol => ({
					name: item.name,
					kind: kinds[item.kind] ?? SymbolKind.Variable,
					range: { start: positionAt(text, item.from), end: positionAt(text, item.to) },
					selectionRange: { start: positionAt(text, item.from), end: positionAt(text, item.to) },
				}));
			}
			case "textDocument/signatureHelp": {
				const offset = offsetAt(text, position);
				const match = /([A-Za-z_][A-Za-z0-9_]*)\([^()]*$/.exec(text.slice(0, offset));
				const item = match && declared.find((entry) => entry.name === match[1] && entry.kind === "function");
				if (!item) return null;
				const parameters = item.params.slice(1, -1).split(",").filter(Boolean).map((label) => ({ label: label.trim() }));
				return { signatures: [{ label: `${item.name}${item.params}`, parameters }], activeSignature: 0, activeParameter: 0 };
			}
			default:
				return METHOD_NOT_HANDLED;
		}
	},
}));
