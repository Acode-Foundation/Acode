import {
	LanguageSupport,
	StreamLanguage,
	type StringStream,
} from "@codemirror/language";

type Tokenizer = (stream: StringStream, state: NimState) => string | null;

interface NimState {
	cur: Tokenizer;
	stack: Tokenizer[];
	commentDepth: number;
	expectDefinition: boolean;
}

const controlKeywords = new Set([
	"block",
	"break",
	"case",
	"continue",
	"defer",
	"do",
	"elif",
	"else",
	"end",
	"except",
	"finally",
	"for",
	"if",
	"of",
	"raise",
	"return",
	"try",
	"when",
	"while",
	"yield",
]);

const definitionKeywords = new Set([
	"concept",
	"const",
	"converter",
	"distinct",
	"enum",
	"func",
	"interface",
	"iterator",
	"let",
	"macro",
	"method",
	"object",
	"proc",
	"template",
	"tuple",
	"type",
	"using",
	"var",
]);

const moduleKeywords = new Set([
	"bind",
	"export",
	"from",
	"import",
	"include",
	"mixin",
]);

const operatorKeywords = new Set([
	"addr",
	"and",
	"as",
	"cast",
	"div",
	"in",
	"is",
	"isnot",
	"mod",
	"not",
	"notin",
	"or",
	"shl",
	"shr",
	"unsafeaddr",
	"xor",
]);

const plainKeywords = new Set([
	"asm",
	"assert",
	"compiles",
	"declared",
	"defined",
	"definedinscope",
	"discard",
	"out",
	"parallel",
	"ptr",
	"ref",
	"sizeof",
	"spawn",
	"static",
]);

const builtinTypes = new Set([
	"any",
	"array",
	"auto",
	"bool",
	"byte",
	"cfloat",
	"char",
	"cint",
	"clong",
	"csizet",
	"cstring",
	"float",
	"float32",
	"float64",
	"int",
	"int8",
	"int16",
	"int32",
	"int64",
	"openarray",
	"pointer",
	"range",
	"seq",
	"set",
	"string",
	"tuple",
	"typed",
	"typedesc",
	"uint",
	"uint8",
	"uint16",
	"uint32",
	"uint64",
	"untyped",
	"varargs",
	"void",
]);

const routineKeywords = new Set([
	"converter",
	"func",
	"iterator",
	"macro",
	"method",
	"proc",
	"template",
]);

const builtinFunctions = new Set([
	"add",
	"card",
	"chr",
	"contains",
	"dealloc",
	"dec",
	"echo",
	"excl",
	"high",
	"inc",
	"incl",
	"len",
	"low",
	"new",
	"newseq",
	"ord",
	"pop",
	"ze",
]);

const numberPattern =
	/^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]+)(?:[eE][+-]?\d[\d_]*)?(?:'[A-Za-z0-9]+)?/;
const identifierPattern = /[A-Za-z0-9_]/;

const nimLanguage = StreamLanguage.define<NimState>({
	name: "nim",
	startState() {
		return {
			cur: normal,
			stack: [],
			commentDepth: 0,
			expectDefinition: false,
		};
	},
	copyState(state) {
		return {
			...state,
			stack: state.stack.slice(),
		};
	},
	token(stream, state) {
		if (stream.eatSpace()) return null;
		return state.cur(stream, state);
	},
	languageData: {
		commentTokens: { line: "#", block: { open: "#[", close: "]#" } },
		closeBrackets: { brackets: ["(", "[", "{", '"', "'", "`"] },
		indentOnInput: /^\s*(?:elif|else|except|finally|of|end)\b/,
	},
});

export function nim() {
	return new LanguageSupport(nimLanguage);
}

function normal(stream: StringStream, state: NimState) {
	const char = stream.next();
	if (!char) return null;

	if (char === "#") {
		if (stream.eat("[")) {
			enterBlockComment(state, false);
			return state.cur(stream, state);
		}

		if (stream.eat("#") && stream.eat("[")) {
			enterBlockComment(state, true);
			return state.cur(stream, state);
		}

		stream.skipToEnd();
		return "comment";
	}

	if (char === '"' || char === "'") {
		if (char === '"' && stream.eat('"')) {
			if (stream.eat('"')) {
				pushTokenizer(state, tripleQuotedString);
				return state.cur(stream, state);
			}
			return "string";
		}

		pushTokenizer(state, quotedString(char, false));
		return state.cur(stream, state);
	}

	if (char === "{" && stream.eat(".")) {
		pushTokenizer(state, pragma());
		return state.cur(stream, state);
	}

	if (/\d/.test(char) || (char === "." && /\d/.test(stream.peek() || ""))) {
		stream.backUp(1);
		if (stream.match(numberPattern)) {
			state.expectDefinition = false;
			return "number";
		}
		stream.next();
	}

	if (/[A-Za-z_]/.test(char)) {
		stream.eatWhile(identifierPattern);
		const word = stream.current();
		if (stream.peek() === '"') {
			stream.next();
			const tripleQuoted =
				stream.peek() === '"' && stream.string.charAt(stream.pos + 1) === '"';
			if (tripleQuoted) {
				stream.next();
				stream.next();
				pushTokenizer(state, tripleQuotedString);
			} else {
				pushTokenizer(state, quotedString('"', true));
			}
			return "string";
		}
		return classifyIdentifier(word, state);
	}

	if ("=+-*/<>@$~&%|!?^.:\\".includes(char)) {
		stream.eatWhile((next) => "=+-*/<>@$~&%|!?^.:\\".includes(next));
		if (char !== ":" && char !== "=") state.expectDefinition = false;
		return "operator";
	}

	if ("()[]{}".includes(char)) {
		state.expectDefinition = false;
		return "punctuation";
	}

	if (char === "," || char === ";") {
		state.expectDefinition = false;
		return "punctuation";
	}

	state.expectDefinition = false;
	return null;
}

function enterBlockComment(state: NimState, documentation: boolean) {
	state.commentDepth = 1;
	pushTokenizer(state, blockComment(documentation ? "docComment" : "comment"));
}

function pushTokenizer(state: NimState, tokenizer: Tokenizer) {
	state.stack.push(state.cur);
	state.cur = tokenizer;
}

function popTokenizer(state: NimState) {
	state.cur = state.stack.pop() || normal;
}

function blockComment(style: string): Tokenizer {
	return (stream, state) => {
		while (true) {
			const char = stream.next();
			if (char == null) break;

			if (char === "#") {
				if (stream.eat("[")) {
					state.commentDepth++;
					continue;
				}
				if (stream.eat("#") && stream.eat("[")) {
					state.commentDepth++;
					continue;
				}
			}

			if (char === "]" && stream.eat("#")) {
				if (style === "docComment") {
					if (!stream.eat("#")) {
						stream.backUp(1);
						continue;
					}
				}
				state.commentDepth--;
				if (state.commentDepth <= 0) {
					state.commentDepth = 0;
					popTokenizer(state);
					break;
				}
			}
		}

		return style;
	};
}

function quotedString(quote: string, raw: boolean): Tokenizer {
	return (stream, state) => {
		let escaped = false;
		while (true) {
			const char = stream.next();
			if (char == null) {
				popTokenizer(state);
				break;
			}

			if (raw && char === quote && stream.peek() === quote) {
				stream.next();
				continue;
			}

			if (char === quote && (raw || !escaped)) {
				popTokenizer(state);
				break;
			}

			escaped = !escaped && char === "\\";
		}

		return quote === "'" ? "character" : "string";
	};
}

const tripleQuotedString: Tokenizer = (stream, state) => {
	while (true) {
		const char = stream.next();
		if (char == null) break;
		if (char === '"' && stream.eat('"') && stream.eat('"')) {
			popTokenizer(state);
			break;
		}
	}

	return "string";
};

function pragma(): Tokenizer {
	let quote: string | null = null;
	let escaped = false;

	return (stream, state) => {
		while (true) {
			const char = stream.next();
			if (char == null) break;

			if (quote) {
				if (char === quote && !escaped) quote = null;
				escaped = !escaped && char === "\\";
				continue;
			}

			if (char === '"' || char === "'") {
				quote = char;
				escaped = false;
				continue;
			}

			if (char === "." && stream.eat("}")) {
				popTokenizer(state);
				break;
			}
		}

		return "meta";
	};
}

function classifyIdentifier(word: string, state: NimState) {
	const normalized = word.toLowerCase().replaceAll("_", "");

	if (state.expectDefinition) {
		state.expectDefinition = false;
		return "variableName.function.definition";
	}

	if (definitionKeywords.has(normalized)) {
		state.expectDefinition = routineKeywords.has(normalized);
		return "definitionKeyword";
	}

	if (controlKeywords.has(normalized)) return "controlKeyword";
	if (moduleKeywords.has(normalized)) return "moduleKeyword";
	if (operatorKeywords.has(normalized)) return "operatorKeyword";
	if (plainKeywords.has(normalized)) return "keyword";
	if (builtinTypes.has(normalized)) return "typeName";
	if (normalized === "true" || normalized === "false") return "bool";
	if (normalized === "nil") return "null";
	if (builtinFunctions.has(normalized)) return "variableName.standard";
	return "variableName";
}

export { nimLanguage };
