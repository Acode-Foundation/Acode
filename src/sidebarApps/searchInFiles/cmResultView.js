import { EditorState, StateEffect, StateField } from "@codemirror/state";
import {
	Decoration,
	EditorView,
	ViewPlugin,
	WidgetType,
} from "@codemirror/view";
import appSettings from "lib/settings";
import helpers from "utils/helpers";
import renderAhead from "./renderAhead";

const NO_GROUPS = { decos: Decoration.none, lastHeader: 0, files: new Map() };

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
 * @param {()=>void} [opts.onViewportChange] - called after the visible rows change
 */
export function createSearchResultView(
	container,
	{ onLineClick, getWords, getFileInfo, getRegex, onViewportChange },
) {
	let view;
	let isGhostText = false;

	// Effect and field to maintain collapsed headers (by line number)
	const toggleFold = StateEffect.define();
	const refreshHeaders = StateEffect.define();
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

	function eachGroup(doc, firstLine, fn) {
		// Groups start at lines not beginning with a tab
		let group = null;
		let number = firstLine;
		let from = doc.line(firstLine).from;
		for (const text of doc.iterLines(firstLine)) {
			const to = from + text.length;
			if (!text.startsWith("\t")) {
				if (group) fn(group);
				group = { start: number, from, headerTo: to, end: number, to };
			} else if (group) {
				group.end = number;
				group.to = to;
			}
			number++;
			from = to + 1;
		}
		if (group) fn(group);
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

	function buildGroups(state) {
		if (isGhostText || state.doc.length === 0) return NO_GROUPS;
		const files = new Map();
		const { ranges, lastHeader } = buildGroupRanges(state, 1, files);
		return { decos: Decoration.set(ranges, true), lastHeader, files };
	}

	/**
	 * Results stream in at the end, so only the last group and the new ones are
	 * rebuilt. Returns null when earlier groups are affected too.
	 */
	function appendGroups(groups, tr) {
		const oldDoc = tr.startState.doc;
		if (isGhostText || !groups.lastHeader) return null;
		if (tr.changes.touchesRange(0, oldDoc.length - 1)) return null;

		const { lastHeader, files } = groups;
		const from = oldDoc.line(lastHeader).from;
		const added = buildGroupRanges(tr.state, lastHeader, files, true);
		if (!added) return null;
		return {
			decos: groups.decos.update({
				filterFrom: from,
				filter: (position) => position < from,
				add: added.ranges,
				sort: true,
			}),
			lastHeader: added.lastHeader,
			files,
		};
	}

	function buildGroupRanges(state, firstLine, files, isAppend = false) {
		const { doc } = state;
		const folded = state.field(foldState, false) || new Set();
		const ranges = [];
		let lastHeader = 0;
		let hasRepeatedFile = false;
		// Build header chevrons and collapses per group
		eachGroup(doc, firstLine, ({ start, end, from, headerTo, to }) => {
			lastHeader = start;
			const key = start - 1;
			const collapsed = folded.has(key); // zero-based line index
			// Header line class and chevron widget
			ranges.push(Decoration.line({ class: "cm-fileName" }).range(from));
			// File icon
			const fileInfo = getFileInfo?.(key) || {};
			// A file split across groups shows its total on every header.
			const isKnownGroup = isAppend && start === firstLine;
			const groupCount = (files.get(fileInfo) || 0) + (isKnownGroup ? 0 : 1);
			if (groupCount > 1) hasRepeatedFile = true;
			files.set(fileInfo, groupCount);
			const fname =
				typeof fileInfo === "string" ? fileInfo : fileInfo.name || "";
			const iconClass = helpers.getIconForFile(fname);
			ranges.push(
				Decoration.widget({
					widget: new FileIconWidget(iconClass, fname),
					side: -1,
				}).range(from),
			);
			// Count badge on right
			const count =
				typeof fileInfo === "object" && Number.isFinite(fileInfo.count)
					? fileInfo.count
					: Math.max(0, end - start);
			ranges.push(
				Decoration.widget({ widget: new CountWidget(count), side: 1 }).range(
					headerTo,
				),
			);
			ranges.push(
				Decoration.widget({
					widget: new ChevronWidget(collapsed),
					side: 1,
				}).range(headerTo),
			);

			if (collapsed && end > start) {
				// Hide content lines and show a summary placeholder
				const contentFrom = headerTo + 1;
				ranges.push(Decoration.replace({ block: true }).range(contentFrom, to));
				ranges.push(
					Decoration.widget({
						widget: new SummaryWidget(`${count} result${count > 1 ? "s" : ""}`),
						side: 1,
						block: true,
					}).range(contentFrom),
				);
			}
		});

		return isAppend && hasRepeatedFile ? null : { ranges, lastHeader };
	}

	const groupDecoField = StateField.define({
		create(state) {
			return buildGroups(state);
		},
		update(groups, tr) {
			if (tr.docChanged) {
				return appendGroups(groups, tr) || buildGroups(tr.state);
			}
			if (
				tr.startState.field(foldState, false) !==
					tr.state.field(foldState, false) ||
				tr.effects.some((effect) => effect.is(refreshHeaders))
			) {
				return buildGroups(tr.state);
			}
			return groups;
		},
		provide: (f) => EditorView.decorations.from(f, (groups) => groups.decos),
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
			EditorView.updateListener.of((update) => {
				if (update.viewportChanged) onViewportChange?.();
			}),
		],
	});

	view = new EditorView({ state, parent: container });
	renderAhead(view);

	return {
		setValue(text) {
			isGhostText = false;
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: text || "" },
			});
		},
		insert(text) {
			if (!text) return;
			view.dispatch({
				changes: { from: view.state.doc.length, insert: text },
				// CodeMirror follows the end of the document when scrolled to it,
				// which would load every remaining result one batch after another.
				effects: isScrolledToEnd(view.scrollDOM) ? view.scrollSnapshot() : [],
			});
		},
		refreshHeaders() {
			view.dispatch({ effects: refreshHeaders.of(null) });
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
		get linesBelowViewport() {
			const { doc } = view.state;
			return doc.lines - doc.lineAt(view.viewport.to).number;
		},
		get view() {
			return view;
		},
	};
}

function isScrolledToEnd({ scrollTop, scrollHeight, clientHeight }) {
	return scrollTop > 1 && scrollHeight - clientHeight - scrollTop < 5;
}
