import {
	LanguageSupport,
	StreamLanguage,
	type StringStream,
} from "@codemirror/language";

const keywords = new Set([
	"let", "show", "if", "else", "while", "for", "in", "function",
	"return", "break", "continue", "try", "catch", "import", "class",
	"public", "private", "protected", "static", "interface", "abstract",
	"implements", "enum", "switch", "case", "default", "super", "new",
]);
const builtins = new Set([
	"input", "to_number", "to_string", "length", "push", "pop", "map",
	"get", "set", "keys", "values", "read_file", "write_file",
	"append_file", "file_exists", "split", "join", "abs", "sqrt", "pow",
	"floor", "ceil", "round", "min", "max", "gui_window", "gui_text",
	"gui_label", "gui_button", "gui_input", "gui_style", "gui_layout",
	"gui_value", "gui_event", "gui_show", "gui_on_click",
]);

function token(stream: StringStream): string | null {
	if (stream.eatSpace()) return null;
	if (stream.match(/^#.*$/) || stream.match(/^\/\/.*$/)) return "comment";

	const quote = stream.peek();
	if (quote === "\"" || quote === "'") {
		stream.next();
		let escaped = false;
		while (!stream.eol()) {
			const char = stream.next();
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === quote) break;
		}
		return "string";
	}

	if (stream.match(/^(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/)) {
		return "number";
	}
	if (stream.match(/^(?:true|false)\b/)) return "bool";
	if (stream.match(/^null\b/)) return "null";

	if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
		const word = stream.current();
		if (keywords.has(word)) return "keyword";
		if (builtins.has(word)) return "builtin";
		if (/^[A-Z]/.test(word)) return "typeName";
		return "variableName";
	}
	if (stream.match(/^(?:==|!=|<=|>=|&&|\|\||\.\.|[+*/%=<>!-])/)) {
		return "operator";
	}
	if (stream.match(/^[(){}\[\],.:;]/)) return "punctuation";
	stream.next();
	return null;
}

export function baLanguage(): LanguageSupport {
	const language = StreamLanguage.define({
		name: "ba-language",
		startState: () => ({}),
		token,
		languageData: {
			commentTokens: { line: "#" },
			closeBrackets: { brackets: ["(", "[", "{", "\"", "'"] },
			indentOnInput: /^\s*\}/,
		},
	});
	return new LanguageSupport(language);
}
