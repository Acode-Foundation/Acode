import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
	Decoration,
	EditorView,
	ViewPlugin,
	WidgetType,
} from "@codemirror/view";
import appSettings from "lib/settings";
import helpers from "utils/helpers";

const DISPLAY_NEWLINE_PATTERN = "(?: ⏎ )";

function isNewlineCharClass(charClass) {
	const inner = charClass.slice(1, -1);
	if (!inner || inner[0] === "^") return false;
	return inner.replace(/\\r|\\n|\r|\n/g, "") === "";
}

/**
 * Adapts a search regex so newline patterns match the " ⏎ " placeholder
 * used in single-line search result previews.
 */
function adaptRegexSourceForDisplay(source) {
	let out = "";
	for (let i = 0; i < source.length; ) {
		const ch = source[i];
		if (ch === "\\") {
			if (i + 1 >= source.length) {
				out += "\\";
				break;
			}
			if (source.startsWith("\\r?\\n", i)) {
				out += DISPLAY_NEWLINE_PATTERN;
				i += 5;
				continue;
			}
			if (source.startsWith("\\r\\n", i)) {
				out += DISPLAY_NEWLINE_PATTERN;
				i += 4;
				continue;
			}
			const next = source[i + 1];
			if (next === "n" || next === "r") {
				out += DISPLAY_NEWLINE_PATTERN;
				i += 2;
				continue;
			}
			if (next === "s") {
				out += "(?:\\s| ⏎ )";
				i += 2;
				continue;
			}
			out += source.slice(i, i + 2);
			i += 2;
			continue;
		}
		if (ch === "[") {
			let end = i + 1;
			if (end < source.length && source[end] === "^") end++;
			if (end < source.length && source[end] === "]") end++;
			while (end < source.length && source[end] !== "]") {
				if (source[end] === "\\" && end + 1 < source.length) end += 2;
				else end++;
			}
			if (end < source.length) {
				const charClass = source.slice(i, end + 1);
				out += isNewlineCharClass(charClass)
					? DISPLAY_NEWLINE_PATTERN
					: charClass;
				i = end + 1;
				continue;
			}
		}
		if (ch === "\r" || ch === "\n") {
			out += DISPLAY_NEWLINE_PATTERN;
			i += source.startsWith("\r\n", i) ? 2 : 1;
			continue;
		}
		out += ch;
		i++;
	}
	return out;
}

function toDisplaySearchRegex(regex) {
	if (!regex?.source) return null;
	const flags = (regex.ignoreCase ? "i" : "") + "g";
	try {
		return new RegExp(adaptRegexSourceForDisplay(regex.source), flags);
	} catch {
		try {
			return new RegExp(regex.source, flags);
		} catch {
			return null;
		}
	}
}

/**
 * CodeMirror view to render search results
 *
 * @param {HTMLElement} container
 * @param {object} opts
 * @param {(lineIndex:number)=>void} opts.onLineClick
 * @param {()=>string[]} opts.getWords - returns list of words to highlight
 * @param {(lineIndex:number)=>object} opts.getFileInfo - file metadata for a result row
 */
export function createSearchResultView(
	container,
	{ onLineClick, getWords, getFileInfo, getRegex },
) {
	let view;
	let isGhostText = false;

	// Effect and field to maintain collapsed headers (by line number)
	const toggleFold = StateEffect.define();
	const foldState = StateField.define({
		create() {
			return new Set();
		},
		update(value, tr) {
			let next = value;
			if (tr.docChanged) {
				if (tr.startState.doc.length === 0 || tr.state.doc.length === 0) {
					next = new Set();
				} else {
					const changedRanges = [];
					tr.changes.iterChangedRanges((fromA, toA) => {
						changedRanges.push({ fromA, toA });
					});
					const mapped = new Set();
					for (const ln of next) {
						if (ln < 0 || ln >= tr.startState.doc.lines) continue;
						const oldFrom = tr.startState.doc.line(ln + 1).from;
						const insideChangedRange = changedRanges.some(
							({ fromA, toA }) => oldFrom >= fromA && oldFrom < toA,
						);
						if (insideChangedRange) continue;
						const newPos = tr.changes.mapPos(oldFrom, 1);
						mapped.add(tr.state.doc.lineAt(newPos).number - 1);
					}
					next = mapped;
				}
			}
			for (const e of tr.effects) {
				if (e.is(toggleFold)) {
					if (next === value) next = new Set(value);
					const ln = e.value;
					if (next.has(ln)) next.delete(ln);
					else next.add(ln);
				}
			}
			return next;
		},
	});

	function eachGroup(doc, fn) {
		// Groups start at lines not beginning with a tab
		const total = doc.lines;
		let start = 1;
		while (start <= total) {
			const header = doc.line(start);
			// If header starts with tab, advance until a non-tab header
			if (header.text.startsWith("\t")) {
				start++;
				continue;
			}
			let end = start;
			for (let i = start + 1; i <= total; i++) {
				const line = doc.line(i);
				if (!line.text.startsWith("\t")) break;
				end = i;
			}
			fn({ start, end });
			start = end + 1;
		}
	}

	class ChevronWidget extends WidgetType {
		constructor(collapsed) {
			super();
			this.collapsed = collapsed;
		}
		eq(other) {
			return other.collapsed === this.collapsed;
		}
		toDOM() {
			const span = document.createElement("span");
			span.className = `cm-foldChevron icon keyboard_arrow_${this.collapsed ? "down" : "up"}`;
			return span;
		}
		ignoreEvent() {
			return false;
		}
	}

	class SummaryWidget extends WidgetType {
		constructor(text) {
			super();
			this.text = text;
		}
		eq(other) {
			return other.text === this.text;
		}
		toDOM() {
			const div = document.createElement("div");
			div.className = "cm-collapsedSummary";
			div.textContent = this.text;
			return div;
		}
		ignoreEvent() {
			return false;
		}
	}

	class CountWidget extends WidgetType {
		constructor(count) {
			super();
			this.count = count;
		}
		eq(other) {
			return other.count === this.count;
		}
		toDOM() {
			const span = document.createElement("span");
			span.className = "cm-fileCount";
			span.textContent = String(this.count);
			return span;
		}
		ignoreEvent() {
			return true;
		}
	}

	class FileIconWidget extends WidgetType {
		constructor(className, name) {
			super();
			this.className = className;
			this.name = name;
		}
		eq(other) {
			return other.className === this.className && other.name === this.name;
		}
		toDOM() {
			const span = document.createElement("span");
			span.className = `${helpers.getIconForFile(this.name)} cm-fileIcon`;
			span.dataset.fileIconName = this.name;
			span.dataset.fileIconExtra = "cm-fileIcon";
			return span;
		}
		ignoreEvent() {
			return false;
		}
	}

	function buildGroupDecos(state) {
		const doc = state.doc;
		const folded = state.field(foldState, false) || new Set();
		if (isGhostText || doc.length === 0 || doc.lines === 0)
			return Decoration.none;

		const builder = [];
		// Build header chevrons and collapses per group
		eachGroup(doc, ({ start, end }) => {
			const header = doc.line(start);
			const key = start - 1;
			const collapsed = folded.has(key); // zero-based line index
			// Header line class and chevron widget
			builder.push(
				Decoration.line({ class: "cm-fileName" }).range(header.from),
			);
			// File icon
			const fileInfo = getFileInfo?.(key) || {};
			const fname =
				typeof fileInfo === "string" ? fileInfo : fileInfo.name || "";
			const iconClass = helpers.getIconForFile(fname);
			builder.push(
				Decoration.widget({
					widget: new FileIconWidget(iconClass, fname),
					side: -1,
				}).range(header.from),
			);
			// Count badge on right
			const count =
				typeof fileInfo === "object" && Number.isFinite(fileInfo.count)
					? fileInfo.count
					: Math.max(0, end - start);
			builder.push(
				Decoration.widget({ widget: new CountWidget(count), side: 1 }).range(
					header.to,
				),
			);
			builder.push(
				Decoration.widget({
					widget: new ChevronWidget(collapsed),
					side: 1,
				}).range(header.to),
			);

			if (collapsed && end > start) {
				// Hide content lines and show a summary placeholder
				const first = doc.line(start + 1);
				const last = doc.line(end);
				builder.push(
					Decoration.replace({ block: true }).range(first.from, last.to),
				);
				const count2 = count;
				builder.push(
					Decoration.widget({
						widget: new SummaryWidget(
							`${count2} result${count2 > 1 ? "s" : ""}`,
						),
						side: 1,
						block: true,
					}).range(first.from),
				);
			}
		});

		return Decoration.set(builder, true);
	}

	const groupDecoField = StateField.define({
		create(state) {
			return buildGroupDecos(state);
		},
		update(decos, tr) {
			if (
				tr.docChanged ||
				tr.startState.field(foldState, false) !==
					tr.state.field(foldState, false)
			) {
				return buildGroupDecos(tr.state);
			}
			return decos.map(tr.changes);
		},
		provide: (f) => EditorView.decorations.from(f),
	});

	const decorationsPlugin = ViewPlugin.fromClass(
		class {
			constructor(view) {
				this.decorations = this.buildDecos(view);
			}

			update(update) {
				if (
					update.docChanged ||
					update.viewportChanged ||
					update.startState.field(foldState) !== update.state.field(foldState)
				) {
					this.decorations = this.buildDecos(update.view);
				}
			}

			buildDecos(view) {
				const builder = [];
				if (isGhostText) return Decoration.none;
				const searchRegex =
					typeof getRegex === "function"
						? toDisplaySearchRegex(getRegex())
						: null;
				const words = searchRegex ? [] : (getWords?.() || []).filter(Boolean);

				let wordRegex = null;
				if (!searchRegex && words.length) {
					const escaped = words
						.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
						.join("|");
					try {
						wordRegex = new RegExp(escaped, "g");
					} catch {}
				}
				// Add match highlights only on visible lines to keep it fast
				const matcher = searchRegex || wordRegex;
				if (matcher) {
					for (const { from, to } of view.visibleRanges) {
						let pos = from;
						while (pos <= to) {
							const line = view.state.doc.lineAt(pos);
							const text = line.text;
							if (text && text.charCodeAt(0) === 9) {
								const lineNumberMatch = text.match(/^\t\d+: /);
								const searchStart = lineNumberMatch
									? lineNumberMatch[0].length
									: 0;
								if (lineNumberMatch) {
									builder.push(
										Decoration.mark({
											class: "cm-resultLineNumber",
										}).range(
											line.from + 1,
											line.from + lineNumberMatch[0].length,
										),
									);
								}
								matcher.lastIndex = 0;
								let m;
								while ((m = matcher.exec(text))) {
									if (m.index < searchStart) {
										if (m.index === matcher.lastIndex) matcher.lastIndex++;
										continue;
									}
									const fromPos = line.from + m.index;
									const toPos = fromPos + m[0].length;
									builder.push(
										Decoration.mark({ class: "cm-match" }).range(
											fromPos,
											toPos,
										),
									);
									if (m.index === matcher.lastIndex) matcher.lastIndex++;
								}
							}
							if (line.to >= to) break;
							pos = line.to + 1;
						}
					}
				}

				return Decoration.set(builder, true);
			}
		},
		{
			decorations: (v) => v.decorations,
			eventHandlers: {
				mousedown(event, view) {
					if (isGhostText) return;
					// Only react when clicking on a line element, not empty space
					const lineEl =
						event.target && event.target.closest
							? event.target.closest(".cm-line")
							: null;
					if (!lineEl) return;
					const pos = view.posAtDOM(lineEl, 0);
					const ln = view.state.doc.lineAt(pos).number - 1; // zero-based
					const lineText = view.state.doc.line(ln + 1).text;
					const clickedHeader = lineEl.classList.contains("cm-fileName");
					const isHeader = lineText.length > 0 && lineText.charCodeAt(0) !== 9;
					if (clickedHeader || isHeader) {
						// Toggle collapse on header click
						view.dispatch({ effects: toggleFold.of(ln) });
						event.preventDefault();
						event.stopPropagation();
						return;
					}
					// Only trigger navigation for match lines (start with tab)
					if (!(lineText && lineText.charCodeAt(0) === 9)) return;
					onLineClick?.(ln);
				},
			},
		},
	);

	const readOnly = EditorState.readOnly.of(true);
	const lineWrap = EditorView.lineWrapping;
	const noCursor = EditorView.editable.of(false);

	function getEditorFontFamily() {
		const font = appSettings?.value?.editorFont || "Roboto Mono";
		return `${font}, Noto Mono, Monaco, monospace`;
	}

	const theme = EditorView.theme({
		"&": {
			fontSize: String(appSettings?.value?.fontSize || "12px"),
			lineHeight: String(appSettings?.value?.lineHeight || 1.5),
		},
		".cm-content": {
			padding: 0,
			fontFamily: getEditorFontFamily(),
		},
		".cm-line": {
			color: "var(--primary-text-color)",
		},
	});

	const state = EditorState.create({
		doc: "",
		extensions: [
			EditorState.tabSize.of(4),
			readOnly,
			noCursor,
			lineWrap,
			theme,
			foldState,
			groupDecoField,
			decorationsPlugin,
		],
	});

	view = new EditorView({ state, parent: container });

	return {
		setValue(text) {
			isGhostText = false;
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: text || "" },
			});
		},
		insert(text) {
			if (!text) return;
			view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
		},
		replaceLines(startLine, endLine, text = "") {
			const doc = view.state.doc;
			if (isGhostText) {
				this.setValue(text);
				return;
			}

			const safeStart = Math.max(0, Math.min(startLine, doc.lines));
			const safeEnd = Math.max(safeStart, Math.min(endLine, doc.lines));
			let from = 0;
			let to = doc.length;
			let insert = text || "";

			if (doc.length === 0) {
				from = 0;
				to = 0;
			} else if (!insert && safeStart < safeEnd) {
				if (safeStart === 0 && safeEnd === doc.lines) {
					from = 0;
					to = doc.length;
				} else if (safeStart === 0) {
					from = 0;
					to = doc.line(safeEnd + 1).from;
				} else {
					from = doc.line(safeStart).to;
					to = doc.line(safeEnd).to;
				}
			} else if (safeStart === safeEnd) {
				if (!insert) return;
				if (safeStart === doc.lines) {
					from = doc.length;
					to = doc.length;
					insert = `\n${insert}`;
				} else {
					from = doc.line(safeStart + 1).from;
					to = from;
					insert = `${insert}\n`;
				}
			} else {
				from = doc.line(safeStart + 1).from;
				to = doc.line(safeEnd).to;
			}

			view.dispatch({
				changes: { from, to, insert },
			});
		},
		setGhostText(text) {
			isGhostText = true;
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: text || "" },
			});
		},
		removeGhostText() {
			isGhostText = false;
			this.setValue("");
		},
		getScrollPosition() {
			return {
				top: view.scrollDOM?.scrollTop ?? 0,
				left: view.scrollDOM?.scrollLeft ?? 0,
			};
		},
		setScrollPosition({ top = 0, left = 0 } = {}) {
			const scroller = view.scrollDOM;
			if (!scroller) return;
			scroller.scrollTop = top;
			scroller.scrollLeft = left;
		},
		get view() {
			return view;
		},
	};
}
