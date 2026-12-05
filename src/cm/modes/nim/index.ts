import {
	LanguageSupport,
	StreamLanguage,
	type StringStream,
} from "@codemirror/language";

interface NimState {
	blockCommentClosers: string[];
	inTripleString: boolean;
}

const NUMBER_PATTERN =
	/^(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)(?:'[iuf]\d*)?/;

const keywords = new Set([
	"addr",
	"and",
	"as",
	"asm",
	"bind",
	"block",
	"break",
	"case",
	"cast",
	"concept",
	"const",
	"continue",
	"converter",
	"defer",
	"discard",
	"distinct",
	"div",
	"do",
	"elif",
	"else",
	"end",
	"enum",
	"except",
	"export",
	"finally",
	"for",
	"from",
	"func",
	"if",
	"import",
	"in",
	"include",
	"interface",
	"is",
	"isnot",
	"iterator",
	"let",
	"macro",
	"method",
	"mixin",
	"mod",
	"not",
	"notin",
	"object",
	"of",
	"or",
	"out",
	"proc",
	"ptr",
	"raise",
	"ref",
	"return",
	"shl",
	"shr",
	"static",
	"template",
	"try",
	"tuple",
	"type",
	"using",
	"var",
	"when",
	"while",
	"xor",
	"yield",
]);

const atoms = new Set(["true", "false", "nil"]);

const builtinTypes = new Set([
	"bool",
	"byte",
	"char",
	"cstring",
	"float",
	"float32",
	"float64",
	"int",
	"int8",
	"int16",
	"int32",
	"int64",
	"pointer",
	"seq",
	"string",
	"uint",
	"uint8",
	"uint16",
	"uint32",
	"uint64",
	"void",
]);

const nimLanguage = StreamLanguage.define<NimState>({
	name: "nim",
	startState() {
		return { blockCommentClosers: [], inTripleString: false };
	},
	copyState(state) {
		return {
			...state,
			blockCommentClosers: [...state.blockCommentClosers],
		};
	},
	token(stream, state) {
		if (state.blockCommentClosers.length > 0) {
			return readBlockComment(stream, state);
		}
		if (state.inTripleString) return readTripleString(stream, state);
		if (stream.eatSpace()) return null;

		if (stream.match("##[")) {
			state.blockCommentClosers.push("]##");
			return readBlockComment(stream, state);
		}
		if (stream.match("#[")) {
			state.blockCommentClosers.push("]#");
			return readBlockComment(stream, state);
		}
		if (stream.match("#")) {
			stream.skipToEnd();
			return "comment";
		}
		if (stream.match('"""')) {
			state.inTripleString = true;
			return readTripleString(stream, state);
		}
		if (stream.match(/^[A-Za-z_]\w*"/)) return readRawString(stream);
		if (stream.match('"')) return readString(stream);
		if (stream.match(/^'(?:\\.|[^'\\])*'?/)) return "string";
		if (stream.match(NUMBER_PATTERN)) return "number";
		if (stream.match(/^[A-Za-z_]\w*/)) return identifierStyle(stream.current());
		if (stream.match(/^[-+*/<>=!~^&|@$%?.:\\]+/)) return "operator";

		stream.next();
		return null;
	},
	languageData: {
		commentTokens: { line: "#" },
	},
});

export function nim(): LanguageSupport {
	return new LanguageSupport(nimLanguage);
}

function identifierStyle(word: string): string | null {
	if (keywords.has(word)) return "keyword";
	if (atoms.has(word)) return "atom";
	if (builtinTypes.has(word)) return "typeName";
	return null;
}

function readBlockComment(stream: StringStream, state: NimState): string {
	while (!stream.eol()) {
		if (stream.match("##[")) {
			state.blockCommentClosers.push("]##");
		} else if (stream.match("#[")) {
			state.blockCommentClosers.push("]#");
		} else if (
			stream.match(
				state.blockCommentClosers[state.blockCommentClosers.length - 1],
			)
		) {
			state.blockCommentClosers.pop();
			if (state.blockCommentClosers.length === 0) break;
		} else {
			stream.next();
		}
	}
	return "comment";
}

function readTripleString(stream: StringStream, state: NimState): string {
	while (!stream.eol()) {
		if (stream.match('"""')) {
			state.inTripleString = false;
			break;
		}
		stream.next();
	}
	return "string";
}

function readString(stream: StringStream): string {
	while (!stream.eol()) {
		const character = stream.next();
		if (character === "\\") stream.next();
		else if (character === '"') break;
	}
	return "string";
}

function readRawString(stream: StringStream): string {
	while (!stream.eol()) {
		if (stream.next() === '"') {
			if (stream.eat('"')) continue;
			break;
		}
	}
	return "string";
}
