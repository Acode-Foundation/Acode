import fsOperation, { hasProvider } from "fileSystem";
// CodeMirror imports for document state management
import { EditorSelection, EditorState } from "@codemirror/state";
import {
	focusEditorIfEditable,
	reconfigureEditorReadOnly,
} from "cm/editorReadOnly";
import { clearSelection, getDocText } from "cm/editorUtils";
import { getMode, getModeForPath } from "cm/modelist";
import quickTools from "components/quickTools";
import Sidebar from "components/sidebar";
import tile from "components/tile";
import toast from "components/toast";
import confirm from "dialogs/confirm";
import DOMPurify from "dompurify";
import startDrag from "handlers/editorFileTab";
import actions from "handlers/quickTools";
import { openTabContextMenuOnRelease } from "handlers/tabContextMenu";
import tag from "html-tag-js";
import quickToolsAdapters from "lib/quickToolsAdapter";
import { applyHighlightStyles } from "utils/codeHighlight";
import { detectEol, normalizeEol } from "utils/eol";
import haptic from "utils/haptic";
import helpers from "utils/helpers";
import loadMimeTypes from "utils/mimeTypes";
import { readRemoteFilePreview } from "utils/remoteFilePreview";
import Url from "utils/Url";
import config from "./config";
import openFolder from "./openFolder";
import recommendModePlugin from "./recommendModePlugin";
import runLazily from "./runLazily";
import saveFile from "./saveFile";
import appSettings from "./settings";

/** Characters, about 8 MB of plain text. */
const LARGE_DOC_LENGTH = 8_000_000;

let lastLargeLoad = Promise.resolve();

let mainCSSStyleSheet = null;
// Read main.css once at startup: parsing its text for the first tab page is
// much cheaper than serializing every rule of the document's sheet.
const mainCSSText = preloadMainCSSText();
// Internal save origin; plugin save events keep their existing shape.
export const AUTO_SAVE = Symbol("auto-save");

function restoreSessionSelection(state, selection) {
	if (!selection?.ranges?.length) return state;

	const docLength = state.doc.length;
	const ranges = selection.ranges.map((range) => {
		const from = Math.max(0, Math.min(docLength, range.from | 0));
		const to = Math.max(0, Math.min(docLength, range.to | 0));
		return EditorSelection.range(from, to);
	});
	const mainIndex =
		selection.mainIndex >= 0 && selection.mainIndex < ranges.length
			? selection.mainIndex
			: 0;

	return state.update({
		selection: EditorSelection.create(ranges, mainIndex),
	}).state;
}

function preloadMainCSSText() {
	const preload = { value: null };
	const href = document.querySelector(
		'link[rel="stylesheet"][href$="main.css"]',
	)?.href;
	if (!href) return preload;
	fetch(href)
		.then((response) => (response.ok ? response.text() : null))
		.then((text) => {
			if (!mainCSSStyleSheet) preload.value = text;
		})
		.catch((error) => console.warn("Failed to preload main.css", error));
	return preload;
}

function getMainCSSStyleSheet() {
	if (mainCSSStyleSheet) return mainCSSStyleSheet;
	for (const sheet of document.styleSheets) {
		if (sheet.href && sheet.href.endsWith("main.css")) {
			return sheet;
		}
	}
	return null;
}

export function syncQuickToolsVisibility(file) {
	const { $toggler } = quickTools;
	const hideForFile = !quickToolsAdapters.visible(file);

	clearTimeout($toggler._hideTimeout);
	if (hideForFile || !appSettings.value.floatingButton) {
		$toggler.classList.add("hide");
		$toggler._hideTimeout = setTimeout(() => {
			$toggler.remove();
			$toggler._hideTimeout = null;
		}, 300);
	} else {
		$toggler._hideTimeout = null;
		$toggler.classList.remove("hide");
		if (!$toggler.isConnected) {
			root.appendOuter($toggler);
		}
	}

	if (hideForFile) {
		actions("set-height", { height: 0, save: false });
		return;
	}

	const quickToolsHeight =
		appSettings.value.quickTools !== undefined
			? appSettings.value.quickTools
			: 1;
	actions("set-height", { height: quickToolsHeight, save: false });
}

function isTouchDevice() {
	return (
		typeof navigator !== "undefined" &&
		Number(navigator.maxTouchPoints || 0) > 0
	);
}

/**
 * Creates a Proxy around an EditorState that provides Ace-compatible methods.
 * @param {EditorState} state - The raw CodeMirror EditorState
 * @param {EditorFile} file - The parent EditorFile instance
 * @returns {Proxy} Proxied state with Ace-compatible methods
 */
function createSessionProxy(state, file) {
	if (!state) return null;

	/**
	 * Convert Ace position {row, column} to CodeMirror offset
	 */
	function positionToOffset(pos, doc) {
		if (!pos || !doc) return 0;
		try {
			const lineNum = Math.max(1, Math.min((pos.row ?? 0) + 1, doc.lines));
			const line = doc.line(lineNum);
			const col = Math.max(0, Math.min(pos.column ?? 0, line.length));
			return line.from + col;
		} catch (_) {
			return 0;
		}
	}

	/**
	 * Convert CodeMirror offset to Ace position {row, column}
	 */
	function offsetToPosition(offset, doc) {
		if (!doc) return { row: 0, column: 0 };
		try {
			const line = doc.lineAt(offset);
			return { row: line.number - 1, column: offset - line.from };
		} catch (_) {
			return { row: 0, column: 0 };
		}
	}

	function recordInactiveEdit() {
		if (file.markChanged === false) return;
		file.markEdited();
		file.scheduleCacheWrite();
		editorManager.emit("file-content-changed", file);
		editorManager.onupdate("file-changed");
		editorManager.emit("update", "file-changed");
		editorManager.scheduleAutosave?.(file);
	}

	/**
	 * The view showing this file, focused or not. Editing only the stored state
	 * of a file shown in a pane would be undone when that pane syncs back.
	 */
	function getLiveView() {
		const pane = editorManager.getFilePane?.(file);
		if (pane?.editor && pane.activeFile?.id === file.id) return pane.editor;
		const { activeFile, editor } = editorManager;
		return activeFile?.id === file.id ? editor : null;
	}

	/**
	 * @param {EditorState} state
	 * @param {(doc: import("@codemirror/state").Text) => import("@codemirror/state").ChangeSpec} createChanges
	 */
	function applyChanges(state, createChanges) {
		const view = getLiveView();
		if (view) {
			view.dispatch({ changes: createChanges(view.state.doc) });
			return;
		}
		file._setRawSession(
			state.update({ changes: createChanges(state.doc) }).state,
		);
		recordInactiveEdit();
	}

	return new Proxy(state, {
		get(target, prop) {
			if (prop === "__rawState") {
				return target;
			}

			// Ace-compatible method: getValue()
			if (prop === "getValue") {
				return () => getDocText(target.doc);
			}

			// Ace-compatible method: setValue(text)
			if (prop === "setValue") {
				return (text) => {
					const insert = String(text ?? "");
					applyChanges(target, (doc) => ({ from: 0, to: doc.length, insert }));
				};
			}

			// Ace-compatible method: getLine(row)
			if (prop === "getLine") {
				return (row) => {
					try {
						return target.doc.line(row + 1).text;
					} catch (_) {
						return "";
					}
				};
			}

			// Ace-compatible method: getLength()
			if (prop === "getLength") {
				return () => target.doc.lines;
			}

			// Ace-compatible method: getTextRange(range)
			if (prop === "getTextRange") {
				return (range) => {
					if (!range) return "";
					try {
						const from = positionToOffset(range.start, target.doc);
						const to = positionToOffset(range.end, target.doc);
						return target.doc.sliceString(from, to);
					} catch (_) {
						return "";
					}
				};
			}

			// Ace-compatible method: insert(position, text)
			if (prop === "insert") {
				return (position, text) => {
					const insert = String(text ?? "");
					applyChanges(target, (doc) => ({
						from: positionToOffset(position, doc),
						insert,
					}));
				};
			}

			// Ace-compatible method: remove(range)
			if (prop === "remove") {
				return (range) => {
					if (!range) return "";
					const from = positionToOffset(range.start, target.doc);
					const to = positionToOffset(range.end, target.doc);
					const removed = target.doc.sliceString(from, to);
					applyChanges(target, () => ({ from, to, insert: "" }));
					return removed;
				};
			}

			// Ace-compatible method: replace(range, text)
			if (prop === "replace") {
				return (range, text) => {
					if (!range) return;
					const insert = String(text ?? "");
					applyChanges(target, (doc) => ({
						from: positionToOffset(range.start, doc),
						to: positionToOffset(range.end, doc),
						insert,
					}));
				};
			}

			// Ace-compatible method: getWordRange(row, column)
			if (prop === "getWordRange") {
				return (row, column) => {
					const offset = positionToOffset({ row, column }, target.doc);
					const word = target.wordAt(offset);
					if (word) {
						return {
							start: offsetToPosition(word.from, target.doc),
							end: offsetToPosition(word.to, target.doc),
						};
					}
					return { start: { row, column }, end: { row, column } };
				};
			}

			// Pass through all other properties to the real EditorState
			const value = target[prop];
			if (typeof value === "function") {
				return value.bind(target);
			}
			return value;
		},
	});
}

/**
 * @typedef {'run'|'save'|'change'|'focus'|'blur'|'close'|'rename'|'load'|'loadError'|'loadStart'|'loadEnd'|'changeMode'|'changeEncoding'|'changeReadOnly'} FileEvents
 */

/**
 * @typedef {object}  FileOptions new file options
 * @property {boolean} [isUnsaved] weather file needs to saved
 * @property {render} [render] make file active
 * @property {string} [id] ID for the file
 * @property {string} [type] kind of tab, "editor" by default
 * @property {HTMLElement | string} [content] what a custom tab shows
 * @property {string} [tabIcon] classes of the tab icon
 * @property {boolean} [hideQuickTools] hide the quick tools while the tab is active
 * @property {string} [uri] uri of the file
 * @property {string} [text] session text
 * @property {boolean} [editable] enable file to edit or not
 * @property {boolean} [deletedFile] file do not exists at source
 * @property {'single' | 'tree'} [SAFMode] storage access framework mode
 * @property {string} [encoding] text encoding
 * @property {object} [cursorPos] cursor position
 * @property {number} [scrollLeft] scroll left
 * @property {number} [scrollTop] scroll top
 * @property {Array<Fold>} [folds] folds
 * @property {boolean} [pinned] pin the tab to prevent accidental closing
 * @property {number} [docVersion] current document version for dirty tracking
 * @property {number} [savedVersion] document version last saved or loaded from disk
 * @property {number} [cacheVersion] document version last written to crash cache
 * @property {number} [savedMtime] file mtime last saved or loaded from disk
 * @property {number} [diskMtime] latest known file mtime on disk
 * @property {boolean} [hasDiskConflict] whether editor and disk both changed
 * @property {string} [paneId] target editor pane id
 * @property {object} [pane] target editor pane
 * @property {boolean} [isPanePlaceholder] temporary empty tab for an empty pane
 * @property {boolean} [persistInSession] restore the tab in a future app session
 * @property {'unix'|'windows'} [eol] current end-of-line style
 * @property {'unix'|'windows'|null} [savedEol] end-of-line style last saved or loaded from disk
 * @property {boolean} [eolOverridden] whether the current end-of-line style was explicitly selected
 * @property {boolean} [highlightStyles] adopt static CodeMirror highlight CSS into the custom tab shadow root
 */

export default class EditorFile {
	/**
	 * Type of content this file represents but use page in case of custom pages etc
	 */
	#type = "editor";
	#tabIcon = "file file_type_default";
	/**
	 * Custom content element
	 * @type {HTMLElement}
	 */
	#content = null;
	/**
	 * Whether to hide quicktools for this tab
	 * @type {boolean}
	 */
	hideQuickTools = false;

	/**
	 * Custom stylesheets for tab
	 * @type {string|string[]}
	 */
	stylesheets;

	/**
	 * Custom title function for special tab types
	 * @type {function}
	 */
	#customTitleFn = null;

	/**
	 * If editor was focused before resize
	 */
	focusedBefore = false;
	/**
	 * State of the editor for this file.
	 */
	focused = false;
	/**
	 * Weather the file has completed loading text or not
	 * @type {boolean}
	 */
	loaded = true;
	/**
	 * Weather file is still loading the text from the source
	 * @type {boolean}
	 */
	loading = false;
	/**
	 * Weather file is deleted from source.
	 * @type {boolean}
	 */
	deletedFile = false;
	/**
	 * Raw CodeMirror EditorState. Use session getter to access with Ace-compatible methods.
	 * @type {EditorState}
	 */
	#rawSession = null;
	/** The mode's language loader `currentLanguageExtension` came from. */
	#modeLoader = null;
	/**
	 * Encoding of the text e.g. 'gbk'
	 * @type {string}
	 */
	encoding = appSettings.value.defaultFileEncoding;
	#eol = "unix";
	#savedEol = "unix";
	#eolOverridden = false;
	/**
	 * Weather file is readonly
	 * @type {boolean}
	 */
	readOnly = false;
	/**
	 * mark change when session text is changed
	 * @type {boolean}
	 */
	markChanged = true;
	/**
	 * Storage access framework file mode
	 * @type {'single' | 'tree' | null}
	 */
	#SAFMode = null;
	/**
	 * Name of the file
	 * @type {string}
	 */
	#name = config.DEFAULT_FILE_NAME;
	/**
	 * Location of the file
	 * @type {string}
	 */
	#uri;
	/**
	 * Unique ID of the file, changed when file is renamed or location/uri is changed.
	 * @type {string}
	 */
	#id = config.DEFAULT_FILE_SESSION;
	/**
	 * Associated tile for the file, that is append in the open file list,
	 * when clicked make the file active.
	 * @type {HTMLElement}
	 */
	#tab;
	/**
	 * Weather file can be edited or not
	 * @type {boolean}
	 */
	#editable = true;
	/**
	 * Prevents the tab from being closed until it is unpinned.
	 * @type {boolean}
	 */
	#pinned = false;
	/**
	 * contains information about cursor position, scroll left, scroll top, folds.
	 */
	#loadOptions;
	#loadPromise = null;
	#pendingSave = null;
	/**
	 * Weather file is changed and needs to be saved
	 * @type {boolean}
	 */
	#isUnsaved = false;
	#hasVersionMetadata = false;
	#cacheWriteTimer = null;
	#cacheWritePromise = null;
	#hasCache = false;
	#savedDoc = null;
	/**
	 * Why the last load stopped, while the tab stays open to try again
	 * @type {string|null}
	 */
	loadError = null;
	/**
	 * Whether to show run button or not
	 */
	#canRun = Promise.resolve(false);
	/**
	 * @type {function} event handler
	 */
	#onFilePosChange;
	#events = {
		save: [],
		change: [],
		focus: [],
		blur: [],
		close: [],
		rename: [],
		load: [],
		loaderror: [],
		loadstart: [],
		loadend: [],
		changemode: [],
		run: [],
		canrun: [],
	};

	onsave;
	onchange;
	onfocus;
	onblur;
	onclose;
	onrename;
	onload;
	onloaderror;
	onloadstart;
	onloadend;
	onchangemode;
	onrun;
	oncanrun;
	onpinstatechange;

	docVersion = 0;
	savedVersion = 0;
	cacheVersion = 0;
	savedMtime = null;
	diskMtime = null;
	hasDiskConflict = false;
	isPanePlaceholder = false;
	persistInSession = true;
	lastScrollTop = 0;
	lastScrollLeft = 0;
	restoredSelection = null;
	restoredFolds = null;

	/**
	 *
	 * @param {string} [filename] name of file.
	 * @param {FileOptions} [options]  file create options
	 */
	constructor(filename, options) {
		const { addFile, getFile } = editorManager;
		let doesExists = null;

		this.hideQuickTools = options?.hideQuickTools || false;
		this.paneId = options?.paneId || options?.pane?.id || null;
		this.isPanePlaceholder = !!options?.isPanePlaceholder;
		this.persistInSession = options?.persistInSession !== false;

		// if options are passed
		if (options) {
			// if options doesn't contains id, and provide a new id
			if (!options.id) {
				if (options.uri) this.#id = options.uri.hashCode();
				else this.#id = helpers.uuid();
			} else this.#id = options.id;
		} else if (!options) {
			// if options aren't passed, that means default file is being created
			this.#id = config.DEFAULT_FILE_SESSION;
		}

		if (options?.type) {
			this.#type = options.type;
			if (this.#type !== "editor") {
				let container;
				let shadow;

				if (this.#type === "terminal") {
					container = tag("div", {
						className: "tab-page-container",
					});
					const content = tag("div", {
						className: "tab-page-content",
					});
					content.appendChild(options?.content);
					container.appendChild(content);
					this.#content = container;
				} else {
					container = <div className="tab-page-container" />;

					// shadow dom
					shadow = container.attachShadow({ mode: "open" });

					// Add base styles to shadow DOM first
					const sharedSheet = getMainCSSStyleSheet();
					let adopted = false;
					if (sharedSheet) {
						try {
							shadow.adoptedStyleSheets = [sharedSheet];
							adopted = true;
						} catch (e) {
							console.warn(
								"Failed to adopt document stylesheet, attempting constructed fallback",
								e,
							);
							if (
								typeof CSSStyleSheet !== "undefined" &&
								CSSStyleSheet.prototype.replaceSync
							) {
								try {
									const cssText =
										mainCSSText.value ??
										Array.from(sharedSheet.cssRules)
											.map((rule) => rule.cssText)
											.join("\n");
									const constructedSheet = new CSSStyleSheet({
										baseURL: sharedSheet.href,
									});
									constructedSheet.replaceSync(cssText);
									mainCSSText.value = null;
									shadow.adoptedStyleSheets = [constructedSheet];
									adopted = true;
									mainCSSStyleSheet = constructedSheet;
								} catch (innerError) {
									console.warn(
										"Failed constructed stylesheet fallback",
										innerError,
									);
								}
							}
						}
					}

					if (!adopted) {
						shadow.appendChild(<link rel="stylesheet" href="build/main.css" />);
					}

					// Handle custom stylesheets if provided
					if (options.stylesheets) {
						this.#addCustomStyles(options.stylesheets, shadow);
					}

					if (options.highlightStyles) {
						applyHighlightStyles(shadow);
					}

					const content = <div className="tab-page-content" />;

					if (typeof options.content === "string") {
						content.innerHTML = DOMPurify.sanitize(options.content);
					} else {
						content.appendChild(options.content);
					}

					// Append content container to shadow DOM
					shadow.appendChild(content);

					this.#content = container;
				}
			} else {
				this.#content = options.content;
			}
			if (options.tabIcon) {
				this.#tabIcon = options.tabIcon;
			}
		}

		this.#uri = options?.uri;

		if (this.#id) doesExists = getFile(this.#id, "id");
		else if (this.#uri) doesExists = getFile(this.#uri, "uri");

		if (doesExists) {
			doesExists.makeActive();
			return;
		}

		if (filename) this.#name = filename;

		this.#tab = tile({
			text: this.#name,
			...(this.#type !== "editor" && {
				lead: (
					<span className={this.icon} style={{ paddingRight: "5px" }}></span>
				),
			}),
			tail: tag("span", {
				className: "icon cancel",
				dataset: {
					action: "close-file",
				},
			}),
		});

		const editable =
			options?.editable !== undefined ? !!options.editable : !options?.readOnly;

		this.#SAFMode = options?.SAFMode;
		this.docVersion = Number.isFinite(options?.docVersion)
			? options.docVersion
			: options?.isUnsaved
				? 1
				: 0;
		this.savedVersion = Number.isFinite(options?.savedVersion)
			? options.savedVersion
			: options?.isUnsaved
				? 0
				: this.docVersion;
		this.cacheVersion = Number.isFinite(options?.cacheVersion)
			? options.cacheVersion
			: options?.isUnsaved
				? this.docVersion
				: this.savedVersion;
		this.savedMtime = helpers.normalizeMtime(options?.savedMtime);
		this.diskMtime = helpers.normalizeMtime(
			options?.diskMtime ?? options?.savedMtime,
		);
		this.hasDiskConflict = !!options?.hasDiskConflict;
		this.#eol = normalizeEol(options?.eol ?? detectEol(options?.text));
		if (options?.savedEol !== undefined) {
			this.#savedEol =
				options.savedEol === null ? null : normalizeEol(options.savedEol);
		} else if (
			options?.eol !== undefined ||
			options?.text !== undefined ||
			!options?.uri
		) {
			this.#savedEol = this.#eol;
		} else {
			this.#savedEol = null;
		}
		this.#eolOverridden = !!options?.eolOverridden;
		this.#hasVersionMetadata =
			options?.docVersion !== undefined ||
			options?.savedVersion !== undefined ||
			options?.text !== undefined ||
			options?.isUnsaved !== undefined ||
			this.#id === config.DEFAULT_FILE_SESSION;
		this.isUnsaved = options?.isUnsaved ?? this.hasUnsavedChanges();

		if (options?.encoding) {
			this.encoding = options.encoding;
		}

		// if options contains text property then there is no need to load
		// set loaded true

		if (this.#id !== config.DEFAULT_FILE_SESSION) {
			this.loaded = options?.text !== undefined;
		}

		// if not loaded then create load options
		this.readOnly = !editable;
		this.#editable = editable;

		if (!this.loaded) {
			this.#loadOptions = {
				cursorPos: options?.cursorPos,
				scrollLeft: options?.scrollLeft,
				scrollTop: options?.scrollTop,
				folds: options?.folds,
				editable,
			};
			this.lastScrollTop = Number.isFinite(options?.scrollTop)
				? options.scrollTop
				: 0;
			this.lastScrollLeft = Number.isFinite(options?.scrollLeft)
				? options.scrollLeft
				: 0;
			this.restoredSelection = options?.cursorPos || null;
			this.restoredFolds = options?.folds || null;
		}

		this.#onFilePosChange = () => {
			const { openFileListPos } = appSettings.value;
			if (
				openFileListPos === appSettings.OPEN_FILE_LIST_POS_HEADER ||
				openFileListPos === appSettings.OPEN_FILE_LIST_POS_BOTTOM
			) {
				// In tab bar layouts a long press starts a drag; the tab context
				// menu opens when the drag ends without moving (see editorFileTab).
				this.#tab.oncontextmenu = startDrag;
			} else {
				// Sidebar layout has no tab drag, so open the context menu when
				// the long press / right click ends.
				this.#tab.oncontextmenu = (event) => {
					if (appSettings.value.vibrateOnTap) {
						haptic(config.VIBRATION_TIME);
					}
					openTabContextMenuOnRelease(this, event);
				};
			}
		};

		this.#onFilePosChange();
		this.#tab.addEventListener("click", tabOnclick.bind(this));
		appSettings.on("update:openFileListPos", this.#onFilePosChange);
		this.pinned = !!options?.pinned;

		addFile(this);
		editorManager.emit("new-file", this);

		if (this.#type === "editor") {
			this.#rawSession = EditorState.create({
				doc: options?.text || "",
			});
			if (!this.#isUnsaved) {
				this.#savedDoc = this.#rawSession.doc;
			}
			this.setMode();
			this.#setupSession();
		}

		const render = options?.render ?? true;
		// A shown file's language loads while its text is read, not after.
		if (render && this.#type === "editor") this.preloadLanguage();
		if (render) this.render();
		if (this.loaded) void this.scheduleCacheWrite(0);
	}

	get type() {
		return this.#type;
	}

	get tabIcon() {
		return this.#tabIcon;
	}

	get content() {
		return this.#content;
	}

	/**
	 * Session with Ace-compatible methods
	 * Returns a Proxy over the raw EditorState.
	 * @returns {Proxy<EditorState>}
	 */
	get session() {
		return createSessionProxy(this.#rawSession, this);
	}

	/**
	 * Set the session
	 * @param {EditorState} value
	 */
	set session(value) {
		this.#rawSession = value;
	}

	/**
	 * Internal method to update the raw session state.
	 * Used by the Proxy for inactive file updates.
	 * @param {EditorState} state
	 */
	_setRawSession(state) {
		this.#rawSession = state;
	}

	/**
	 * File unique id.
	 */
	get id() {
		return this.#id;
	}

	/**
	 * File unique id.
	 * @param {string} value
	 */
	set id(value) {
		this.#renameCacheFile(value);
		this.#id = value;
	}

	/**
	 * File name
	 */
	get filename() {
		return this.#name;
	}

	/**
	 * File name
	 * @param {string} value
	 */
	set filename(value) {
		if (!value || this.#SAFMode === "single") return;
		if (this.#name === value) return;

		const event = createFileEvent(this);
		this.#emit("rename", event);

		if (event.defaultPrevented) return;

		(async () => {
			if (this.id === config.DEFAULT_FILE_SESSION) {
				this.id = helpers.uuid();
			}

			if (editorManager.activeFile.id === this.id) {
				editorManager.header.text = value;
			}

			// const oldExt = helpers.extname(this.#name);
			const oldExt = Url.extname(this.#name);
			// const newExt = helpers.extname(value);
			const newExt = Url.extname(value);

			this.#tab.text = value;
			this.#name = value;

			if (oldExt !== newExt) this.setMode();

			editorManager.onupdate("rename-file");
			editorManager.emit("rename-file", this);
		})();
	}

	/**
	 * Location of the file i.e. dirname
	 */
	get location() {
		if (this.#SAFMode === "single") return null;
		if (this.#uri) {
			try {
				return Url.dirname(this.#uri);
			} catch (error) {
				return null;
			}
		}
		return null;
	}

	/**
	 * Location of the file i.e. dirname
	 * @param {string} value
	 */
	set location(value) {
		if (!value) return;
		if (this.#SAFMode === "single") return;
		if (this.location === value) return;

		const event = createFileEvent(this);
		this.#emit("rename", event);
		if (event.defaultPrevented) return;

		this.uri = Url.joinName(value, this.filename);
		this.readOnly = false;
	}

	/**
	 * File location on the device
	 */
	get uri() {
		return this.#uri;
	}

	/**
	 *  File location on the device
	 * @param {string} value
	 */
	set uri(value) {
		if (this.#uri === value) return;
		if (!value) {
			this.deletedFile = true;
			this.isUnsaved = true;
			this.#uri = null;
			this.id = helpers.uuid();
		} else {
			this.#uri = value;
			this.deletedFile = false;
			this.readOnly = false;
			this.id = value.hashCode();
		}

		editorManager.onupdate("rename-file");
		editorManager.emit("rename-file", this);

		// if this file is active set sub text of header
		if (editorManager.activeFile.id === this.id) {
			editorManager.header.subText = this.#getTitle();
		}
	}

	/**
	 * End of line
	 */
	get eol() {
		return this.#eol;
	}

	get savedEol() {
		return this.#savedEol;
	}

	adoptEol(value) {
		value = normalizeEol(value);
		this.#savedEol = value;
		if (!this.#eolOverridden) this.#eol = value;
		this.refreshUnsavedState();
	}

	get eolOverridden() {
		return this.#eolOverridden;
	}

	/**
	 * End of line
	 * @param {'windows'|'unix'} value
	 */
	set eol(value) {
		if (this.type !== "editor") return;
		value = normalizeEol(value);
		if (this.eol === value && this.#savedEol !== null) return;

		this.#eolOverridden = true;
		this.#eol = value;
		this.refreshUnsavedState();
		editorManager.onupdate("file-changed");
		editorManager.emit("update", "file-changed");
		editorManager.scheduleAutosave?.(this);
	}

	/**
	 * Weather file can be edit.
	 */
	get editable() {
		return this.#editable;
	}

	/**
	 * Weather file can be edit.
	 * @param {boolean} value
	 */
	set editable(value) {
		if (this.#editable === value) return;
		this.setReadOnly(!value);
		editorManager.onupdate("read-only");
		editorManager.emit("update", "read-only");
		this.#editable = value;
	}

	get isUnsaved() {
		return this.#isUnsaved;
	}

	set isUnsaved(value) {
		value = !!value;
		if (this.#isUnsaved === value) return;
		if (!value && this.#hasVersionMetadata) {
			this.savedVersion = this.docVersion;
			this.hasDiskConflict = false;
			this.#savedDoc = this.#rawSession?.doc || this.#savedDoc;
			this.#savedEol = this.#eol;
		}
		this.#isUnsaved = value;

		this.#updateTab();
	}

	get pinned() {
		return this.#pinned;
	}

	set pinned(value) {
		this.setPinnedState(value);
	}

	setPinnedState(value, options = {}) {
		const { reorder = false, emit = true } = options;
		value = !!value;
		if (this.#pinned === value) return value;

		this.#pinned = value;
		this.#updateTab();
		this.onpinstatechange?.(value);

		if (editorManager.files.includes(this) && reorder) {
			editorManager.moveFileByPinnedState?.(this);
		}

		if (emit) {
			editorManager.onupdate("pin-tab");
			editorManager.emit("update", "pin-tab", this);
		}

		return value;
	}

	togglePinned() {
		return this.setPinnedState(!this.pinned);
	}

	/**
	 * DON'T remove, plugin need this property to get filename.
	 */
	get name() {
		return this.#name;
	}

	/**
	 * Readonly, cache file url
	 */
	get cacheFile() {
		return Url.join(CACHE_STORAGE, this.#id);
	}

	/**
	 * File icon
	 */
	get icon() {
		if (this.#type !== "editor") {
			return this.#tabIcon;
		}
		return helpers.getIconForFile(this.filename);
	}

	get tab() {
		return this.#tab;
	}

	get SAFMode() {
		return this.#SAFMode;
	}

	get hasVersionMetadata() {
		return this.#hasVersionMetadata;
	}

	hasUnsavedChanges() {
		if (this.type !== "editor") return false;
		const currentDoc = this.#rawSession?.doc;
		const eolChanged =
			this.#savedEol === null
				? this.#eolOverridden
				: this.#eol !== this.#savedEol;
		if (currentDoc && this.#savedDoc) {
			return (
				this.hasDiskConflict ||
				this.deletedFile ||
				eolChanged ||
				!currentDoc.eq(this.#savedDoc)
			);
		}
		return (
			this.hasDiskConflict ||
			this.deletedFile ||
			eolChanged ||
			this.docVersion !== this.savedVersion
		);
	}

	refreshUnsavedState() {
		this.isUnsaved = this.hasUnsavedChanges();
		return this.#isUnsaved;
	}

	markLoaded({ mtime, isUnsaved = false, savedDoc = null, eol } = {}) {
		const normalizedMtime = helpers.normalizeMtime(mtime);
		this.#eolOverridden = false;
		if (eol !== undefined) {
			this.#eol = normalizeEol(eol);
			this.#savedEol = this.#eol;
		}
		if (this.#savedEol === null) this.#savedEol = this.#eol;
		this.docVersion = isUnsaved ? 1 : 0;
		this.savedVersion = isUnsaved ? 0 : this.docVersion;
		this.cacheVersion = -1;
		this.savedMtime = normalizedMtime;
		this.diskMtime = normalizedMtime;
		this.hasDiskConflict = false;
		this.#hasVersionMetadata = true;
		this.#savedDoc =
			savedDoc ?? (isUnsaved ? null : this.#rawSession?.doc || null);
		this.isUnsaved = isUnsaved || this.hasUnsavedChanges();
	}

	markEdited({ exact = false } = {}) {
		if (this.type !== "editor") return;
		this.isPanePlaceholder = false;
		if (this.id === config.DEFAULT_FILE_SESSION) {
			this.id = helpers.uuid();
		}
		this.docVersion += 1;
		this.#hasVersionMetadata = true;
		if (exact) {
			this.refreshUnsavedState();
			return;
		}
		if (!this.#isUnsaved) this.isUnsaved = true;
	}

	markSaved({ mtime, savedDoc, savedVersion, eol } = {}) {
		const normalizedMtime = helpers.normalizeMtime(mtime);
		this.#eolOverridden = false;
		this.savedVersion = Number.isFinite(savedVersion)
			? savedVersion
			: this.docVersion;
		this.savedMtime = normalizedMtime;
		this.diskMtime = normalizedMtime;
		this.hasDiskConflict = false;
		this.#hasVersionMetadata = true;
		this.#savedDoc = savedDoc || this.#rawSession?.doc || null;
		this.#savedEol = normalizeEol(eol ?? this.#eol);
		this.isUnsaved = this.hasUnsavedChanges();
	}

	markDiskChanged({ mtime, deleted = false } = {}) {
		this.diskMtime = helpers.normalizeMtime(mtime);
		this.#hasVersionMetadata = true;
		if (deleted) {
			this.deletedFile = true;
			this.isUnsaved = true;
			return;
		}
		this.hasDiskConflict =
			this.docVersion !== this.savedVersion &&
			this.diskMtime !== this.savedMtime;
		this.isUnsaved = this.hasUnsavedChanges();
	}

	scheduleCacheWrite(delay = 1500) {
		if (
			this.type !== "editor" ||
			this.id === config.DEFAULT_FILE_SESSION ||
			!this.canSave
		)
			return Promise.resolve();
		if (this.#hasCache && this.cacheVersion === this.docVersion) {
			return this.#cacheWritePromise || Promise.resolve();
		}
		if (this.#cacheWriteTimer) clearTimeout(this.#cacheWriteTimer);
		if (delay <= 0) return this.flushCacheWrite();
		this.#cacheWriteTimer = setTimeout(() => {
			this.#cacheWriteTimer = null;
			void this.flushCacheWrite();
		}, delay);
		return Promise.resolve();
	}

	async flushCacheWrite() {
		if (
			this.type !== "editor" ||
			this.id === config.DEFAULT_FILE_SESSION ||
			!this.canSave
		)
			return;
		if (this.#cacheWriteTimer) {
			clearTimeout(this.#cacheWriteTimer);
			this.#cacheWriteTimer = null;
		}
		if (this.#cacheWritePromise) {
			await this.#cacheWritePromise;
			return this.flushCacheWrite();
		}
		if (!this.#hasCache || this.cacheVersion !== this.docVersion) {
			this.#cacheWritePromise = this.writeToCache().finally(() => {
				this.#cacheWritePromise = null;
			});
			await this.#cacheWritePromise;
		}
	}

	async writeToCache() {
		// A tab switch can flush a restored tab before its document is ready.
		if (!this.loaded || this.loading || !this.#tab) return;
		const writeVersion = this.docVersion;
		const text = getDocText(this.session.doc);

		try {
			// Restoring a partly written backup would replace the document.
			const tempName = `${this.id}.tmp`;
			const temp = fsOperation(Url.join(CACHE_STORAGE, tempName));
			if (await temp.exists()) await temp.delete();
			if (!this.#tab) return;
			await fsOperation(CACHE_STORAGE).createFile(tempName, text);
			if (!this.#tab) {
				await temp.delete();
				return;
			}
			await temp.renameTo(this.id);
			if (!this.#tab) return;
			this.#hasCache = true;
			this.cacheVersion = writeVersion;
			this.#hasVersionMetadata = true;
			if (this.docVersion !== writeVersion) this.scheduleCacheWrite();
		} catch (error) {
			window.log("error", "Writing to cache failed:");
			window.log("error", error);
		}
	}

	async isChanged() {
		if (this.type !== "editor") return false;
		// if file is not loaded or is loading then it is not changed.
		if (!this.loaded || this.loading) {
			return false;
		}
		if (this.#hasVersionMetadata) {
			return this.hasUnsavedChanges();
		}
		// is changed is called when session text is changed
		// if file has no uri or is readonly that means file is change
		// and need to saved to a location.
		// here readonly means file has uri but has no write permission.
		if (!this.uri || this.readOnly) {
			// if file is default file and text is changed
			if (this.id === config.DEFAULT_FILE_SESSION) {
				// change id when text is changed
				this.id = helpers.uuid();
			}
			return true;
		}

		const protocol = Url.getProtocol(this.#uri);
		const text = getDocText(this.session.doc);

		// Helper for JS-based comparison (used as fallback)
		const jsCompare = async (fileUri) => {
			const fs = fsOperation(fileUri);
			const oldText = await fs.readFile(this.encoding);
			return await system.compareTexts(oldText, text);
		};

		if (/s?ftp:/.test(protocol)) {
			// FTP/SFTP files use cached local file
			const cacheFilename = protocol.slice(0, -1) + this.id;
			const cacheFileUri = Url.join(CACHE_STORAGE, cacheFilename);

			try {
				return await system.compareFileText(cacheFileUri, this.encoding, text);
			} catch (error) {
				console.error(
					"Native compareFileText failed, using JS fallback:",
					error,
				);
				try {
					return await jsCompare(cacheFileUri);
				} catch (fallbackError) {
					console.error(fallbackError);
					return false;
				}
			}
		}

		if (/^(file|content):/.test(protocol)) {
			// file:// and content:// URIs - try native first, fallback to JS
			try {
				return await system.compareFileText(this.uri, this.encoding, text);
			} catch (error) {
				console.error(
					"Native compareFileText failed, using JS fallback:",
					error,
				);
				try {
					return await jsCompare(this.uri);
				} catch (fallbackError) {
					console.error(fallbackError);
					return false;
				}
			}
		}

		// Other protocols - JS reads file, native compares strings
		try {
			return await jsCompare(this.uri);
		} catch (error) {
			console.error(error);
			return false;
		}
	}

	async canRun() {
		if (!this.loaded || this.loading) return false;
		await this.readCanRun();
		return this.#canRun;
	}

	async readCanRun() {
		try {
			const event = createFileEvent(this);
			this.#emit("canrun", event);
			if (event.defaultPrevented) return;

			const folder = openFolder.find(this.uri);
			if (folder) {
				const url = Url.join(folder.url, "index.html");
				const fs = fsOperation(url);
				if (await fs.exists()) {
					this.#canRun = Promise.resolve(true);
					return;
				}
			}

			const runnableFile = /\.((html?)|(md)|(js)|(svg))$/;
			if (runnableFile.test(this.filename)) {
				this.#canRun = Promise.resolve(true);
				return;
			}
			this.#canRun = Promise.resolve(false);
		} catch (error) {
			if (err instanceof Error) throw err;
			else throw new Error(err);
		}
	}

	/**
	 * Set weather to show run button or not
	 * @param {()=>(boolean|Promise<boolean>)} cb callback function that return true if file can run
	 */
	async writeCanRun(cb) {
		if (!cb || typeof cb !== "function") return;
		const res = cb();
		if (res instanceof Promise) {
			this.#canRun = res;
			return;
		}

		this.#canRun = Promise.resolve(res);
	}

	/**
	 * Remove and closes the file.
	 * @param {boolean} force if true, will prompt to save the file
	 */
	async remove(force = false, options = {}) {
		const {
			ignorePinned = false,
			silentPinned = false,
			suppressPanePlaceholder = false,
		} = options || {};
		const isUnsaved = this.refreshUnsavedState();
		const suppressFallback =
			suppressPanePlaceholder && this.isPanePlaceholder && !isUnsaved;

		if (this.id === config.DEFAULT_FILE_SESSION && !editorManager.files.length)
			return false;
		if (this.pinned && !ignorePinned) {
			if (!silentPinned) {
				toast(
					strings["unpin tab before closing"] ||
						"Unpin the tab before closing it.",
				);
			}
			return false;
		}
		if (!force && isUnsaved) {
			const confirmation = await confirm(
				strings.warning,
				strings["unsaved file"],
				false,
				{ confirmText: strings.close, danger: true },
			);
			if (!confirmation) return false;
		}

		this.#destroy();

		const removal = editorManager.removeFileFromPane?.(this);
		if (!removal) {
			editorManager.files = editorManager.files.filter(
				(file) => file.id !== this.id,
			);
		}
		const { activeFile } = editorManager;
		const wasActive = activeFile?.id === this.id;
		if (wasActive) {
			editorManager.activeFile = null;
		}
		const paneClosed =
			!suppressFallback &&
			this.isPanePlaceholder &&
			!isUnsaved &&
			removal?.pane &&
			!removal.nextFile &&
			editorManager.closeEmptyPane?.(removal.pane);
		const { files } = editorManager;
		if (!files.length) {
			Sidebar.hide();
			editorManager.activeFile = null;
			if (!suppressFallback) new EditorFile();
		} else if (
			removal?.wasPaneActive &&
			removal.nextFile &&
			!suppressFallback
		) {
			removal.nextFile.makeActive();
		} else if (
			removal?.wasPaneActive &&
			removal.pane &&
			!removal.nextFile &&
			!paneClosed &&
			!suppressFallback
		) {
			new EditorFile(config.DEFAULT_FILE_NAME, {
				paneId: removal.pane.id,
				text: "",
				isUnsaved: false,
				isPanePlaceholder: true,
			});
		} else if (wasActive && !suppressFallback) {
			(
				editorManager.activePane?.activeFile || files[files.length - 1]
			).makeActive();
		}
		editorManager.onupdate("remove-file");
		editorManager.emit("remove-file", this);
		return true;
	}

	/**
	 * Saves the file.
	 * @returns {Promise<boolean>} true if file is saved, false if not.
	 */
	save(origin) {
		return this.#save(false, origin === AUTO_SAVE);
	}

	/**
	 * Saves the file to a new location.
	 * @returns {Promise<boolean>} true if file is saved, false if not.
	 */
	saveAs() {
		return this.#save(true);
	}

	/** Custom tabs opt into the standard save controls through their save event. */
	get canSave() {
		return (
			!!this.#tab &&
			(this.type !== "editor" || (this.loaded && !this.loading)) &&
			(this.type === "editor" ||
				typeof this.onsave === "function" ||
				this.#events.save.length > 0)
		);
	}

	setReadOnly(value) {
		const readOnly = !!value;
		this.readOnly = readOnly;
		this.#editable = !readOnly;

		try {
			const { readOnlyCompartment } = editorManager;
			if (readOnlyCompartment) {
				const pane = editorManager.getFilePane?.(this);
				const targetEditor =
					pane?.activeFile?.id === this.id
						? pane.editor
						: editorManager.activeFile?.id === this.id
							? editorManager.editor
							: null;
				if (targetEditor) {
					reconfigureEditorReadOnly(
						targetEditor,
						readOnlyCompartment,
						readOnly || !this.loaded || this.loading,
					);
				}
			}
		} catch (error) {
			console.warn(
				`Failed to update read-only state for ${this.filename || this.uri}`,
				error,
			);
		}

		if (editorManager.activeFile?.id === this.id) {
			editorManager.header.subText = this.#getTitle();
		}
	}

	/**
	 * Start loading the file's language before the editor needs it, while the
	 * text of a file being opened or restored is read. The editor takes the
	 * result synchronously if it's in by then, or waits for this load rather
	 * than starting another (`__cmPreloadedLanguage`), so the text is drawn
	 * with colors from its first frame, or as soon as the language is in. On
	 * a slow phone the text was drawn without colors for up to a second.
	 */
	preloadLanguage() {
		const loader = this.currentLanguageExtension;
		const mode = this.currentMode;
		if (typeof loader !== "function") return;
		try {
			const promise = loader();
			if (typeof promise?.then !== "function") return;
			this.__cmPreloadedLanguage = { loader, mode, promise, ext: null };
			promise.then(
				(ext) => {
					if (
						this.currentLanguageExtension === loader &&
						this.currentMode === mode
					)
						this.__cmPreloadedLanguage = {
							loader,
							mode,
							promise,
							ext: ext || [],
						};
				},
				() => {
					if (this.__cmPreloadedLanguage?.promise === promise)
						this.__cmPreloadedLanguage = null;
				},
			);
		} catch (_) {
			// The editor reports language errors when it applies the file.
		}
	}

	/**
	 * Sets syntax highlighting of the file.
	 * @param {string} [mode]
	 * @param {{ recommend?: boolean }} [options]
	 */
	setMode(mode, options = {}) {
		if (this.type !== "editor") return;
		const event = createFileEvent(this);
		this.#emit("changemode", event);
		if (event.defaultPrevented) return;

		if (!mode) mode = helpers.getAssociatedMode(this.filename);

		let modeInfo = mode ? getMode(mode) : null;
		if (!modeInfo) {
			modeInfo = getModeForPath(this.filename);
		}
		mode = modeInfo?.name || String(mode || "text").toLowerCase();

		// Store mode info for later use when creating editor view. setMode runs
		// again for every file once plugins load (one may claim the mode); when
		// the mode and its loader didn't change, the loaded language is kept, or
		// the editor would draw the file without it until it loads again.
		const loader = modeInfo?.getExtension() || null;
		const unchanged = mode === this.currentMode && loader === this.#modeLoader;
		this.currentMode = mode;
		if (!unchanged) {
			this.#modeLoader = loader;
			this.currentLanguageExtension = loader;
			this.__cmCachedLanguageExtension = null;
			this.__cmCachedLanguageSignature = null;
		}
		if (options.recommend !== false) {
			recommendModePlugin(this.filename, modeInfo);
		}

		// sets file icon
		this.#tab.lead(
			<span className={this.icon} style={{ paddingRight: "5px" }}></span>,
		);
	}

	/**
	 * Makes this file active
	 */
	makeActive() {
		const pane = editorManager.getFilePane?.(this) || editorManager.activePane;
		const wasActivePane = editorManager.activePane?.id === pane?.id;
		const { activeFile, switchFile } = editorManager;
		const paneActiveFile = pane?.activeFile;
		const activeEditor = editorManager.editor;
		const editorHadDomFocus =
			activeEditor?.contentDOM === document.activeElement ||
			activeEditor?.contentDOM?.contains(document.activeElement);
		const inactiveFiles = [paneActiveFile, !wasActivePane ? activeFile : null];
		const blurredFileIds = new Set();

		for (const file of inactiveFiles) {
			if (!file || file.id === this.id || blurredFileIds.has(file.id)) continue;
			file.focusedBefore = file.focused;
			file.removeActive();
			blurredFileIds.add(file.id);
		}

		if (activeFile?.id === this.id && wasActivePane) {
			syncQuickToolsVisibility(this);
			void this.load();
			return;
		}

		switchFile(this.id, pane);

		const { editor } = editorManager;

		// Show/hide appropriate content
		if (this.type === "editor") {
			editorManager.container.style.display = "block";
			if (this.focused && editorHadDomFocus && !isTouchDevice()) {
				focusEditorIfEditable(editor);
			} else {
				editor.contentDOM.blur();
				// Ensure any native DOM selection is cleared on blur to avoid sticky selection handles
				try {
					document.getSelection()?.removeAllRanges();
				} catch (error) {
					console.warn("Failed to clear native text selection.", error);
				}
			}
		} else {
			editorManager.container.style.display = "none";
			if (this.content) {
				this.content.style.display = "block";
				if (
					this.content.parentElement !== editorManager.container.parentElement
				) {
					editorManager.container.parentElement.appendChild(this.content);
				}
			}

			if (activeFile && activeFile.type === "editor") {
				clearSelection(editorManager.editor);
			}
		}

		this.#tab.classList.add("active");
		this.#tab.scrollIntoView();

		if (this.type === "editor" && !this.loaded) {
			void this.load();
		}

		syncQuickToolsVisibility(this);

		editorManager.header.subText = this.#getTitle();

		this.#emit("focus", createFileEvent(this));
	}

	removeActive() {
		this.#emit("blur", createFileEvent(this));
	}

	openWith() {
		this.#fileAction("VIEW");
	}

	editWith() {
		this.#fileAction("EDIT", "text/plain");
	}

	share() {
		this.#fileAction("SEND");
	}

	async reload() {
		if (!this.uri) return;

		if (this.refreshUnsavedState()) {
			const confirmation = await confirm(
				strings.warning.toUpperCase(),
				strings["unsaved file"],
			);

			if (!confirmation) return;
		}

		try {
			const fs = fsOperation(this.uri);

			const stat = await fs.stat?.().catch(() => null);
			const mtime = helpers.getStatMtime(stat);

			const value = await fs.readFile(this.encoding);

			this.session.setValue(value);

			this.markLoaded({
				mtime,
				isUnsaved: false,
			});
		} catch (error) {
			console.error("Unable to reload file:", error);
			toast(strings.error);
		}
	}

	runAction() {
		this.#fileAction("RUN");
	}

	run() {
		this.#run(false);
	}

	runFile() {
		this.#run(true);
	}

	render() {
		this.makeActive();

		if (this.id !== config.DEFAULT_FILE_SESSION) {
			const pane = editorManager.getFilePane?.(this);
			const defaultFile = editorManager.getFile(
				config.DEFAULT_FILE_SESSION,
				"id",
			);
			if (defaultFile && editorManager.getFilePane?.(defaultFile) === pane) {
				defaultFile.remove();
			}

			editorManager
				.getPaneFiles?.(this)
				?.filter(
					(file) =>
						file !== this &&
						file.isPanePlaceholder &&
						!file.isUnsaved &&
						editorManager.getFilePane?.(file) === pane,
				)
				.forEach((file) => {
					file.remove(true, { ignorePinned: true });
				});
		}

		// Show/hide editor based on content type
		if (this.#type === "editor") {
			editorManager.container.style.display = "block";
			if (this.#content) this.#content.style.display = "none";
		} else {
			editorManager.container.style.display = "none";
			if (this.#content) {
				this.#content.style.display = "block";
				if (
					this.#content.parentElement !== editorManager.container.parentElement
				) {
					editorManager.container.parentElement.appendChild(this.#content);
				}
			}
		}
	}

	/**
	 * Load this file's document into its stored editor session.
	 * Reuses an in-flight load so session restoration can safely preload tabs.
	 */
	load() {
		if (this.type !== "editor" || this.loaded || !this.#tab)
			return Promise.resolve(this);
		if (this.#loadPromise) return this.#loadPromise;

		this.#loadPromise = this.#loadText().finally(() => {
			this.#loadPromise = null;
		});
		return this.#loadPromise;
	}

	/**
	 * Add event listener
	 * @param {string} event
	 * @param {(this:File, e:Event)=>void} callback
	 */
	on(event, callback) {
		this.#events[event.toLowerCase()]?.push(callback);
	}

	/**
	 * Remove event listener
	 * @param {string} event
	 * @param {(this:File, e:Event)=>void} callback
	 */
	off(event, callback) {
		const events = this.#events[event.toLowerCase()];
		if (!events) return;
		const index = events.indexOf(callback);
		if (index > -1) events.splice(index, 1);
	}

	/**
	 * Add custom stylesheets to shadow DOM
	 * @param {string|string[]} styles URLs or CSS strings
	 * @param {ShadowRoot} shadow Shadow DOM root
	 */
	#addCustomStyles(styles, shadow) {
		if (typeof styles === "string") {
			styles = [styles];
		}

		styles.forEach((style) => {
			if (style.startsWith("http") || style.startsWith("/")) {
				// External stylesheet
				const link = tag("link", {
					rel: "stylesheet",
					href: style,
				});
				shadow.appendChild(link);
			} else {
				// Inline CSS
				const styleElement = tag("style", {
					textContent: style,
				});
				shadow.appendChild(styleElement);
			}
		});
	}

	/**
	 * Add stylesheet to tab's shadow DOM
	 * @param {string} style URL or CSS string
	 */
	addStyle(style) {
		if (this.#type === "editor" || !this.#content) return;

		const shadow = this.#content.shadowRoot;
		this.#addCustomStyles(style, shadow);
	}

	/**
	 * Set custom title function for special tab types
	 * @param {function} titleFn Function that returns the title string
	 */
	setCustomTitle(titleFn) {
		this.#customTitleFn = titleFn;
		// Update header if this file is currently active
		if (editorManager.activeFile && editorManager.activeFile.id === this.id) {
			editorManager.header.subText = this.#getTitle();
		}
	}

	get headerSubtitle() {
		return this.#getTitle();
	}

	/**
	 *
	 * @param {FileAction} action
	 */
	async #fileAction(action, mimeType) {
		try {
			const uri = await this.#getShareableUri();
			if (!mimeType) {
				const mimeTypes = await loadMimeTypes();
				mimeType = mimeTypes.lookup(this.name) || "text/plain";
			}
			system.fileAction(
				uri,
				this.filename,
				action,
				mimeType,
				this.#showNoAppError,
			);
		} catch (error) {
			toast(strings.error);
		}
	}

	async #getShareableUri() {
		if (!this.uri) return null;

		const fs = fsOperation(this.uri);

		if (/^s?ftp:/.test(this.uri)) return fs.localName;

		const { url } = await fs.stat();
		return url;
	}

	/**
	 * Rename cache file.
	 * @param {String} newId
	 */
	async #renameCacheFile(newId) {
		try {
			const fs = fsOperation(this.cacheFile);
			if (!(await fs.exists())) return;
			fs.renameTo(newId);
		} catch (error) {
			window.log("error", "renameCacheFile");
			window.log("error", error);
		}
	}

	/**
	 * Removes cache file
	 */
	async #removeCache() {
		try {
			const fs = fsOperation(this.cacheFile);
			if (!(await fs.exists())) return;
			await fs.delete();
		} catch (error) {
			window.log("error", error);
		}
	}

	async #loadText() {
		if (this.#type !== "editor") return;
		let value = "";
		const protocol = this.uri ? Url.getProtocol(this.uri) : "";
		const isTransportFile = protocol === "ftp:" || protocol === "sftp:";
		const { cursorPos, editable } = this.#loadOptions;
		let started = false;
		let finishLargeLoad = null;
		this.#setLoadError(null);

		try {
			const cacheFs = fsOperation(this.cacheFile);
			const cacheExists = await cacheFs.exists();
			if (!this.#tab) return;
			if (cacheExists) {
				const cacheStat = await cacheFs.stat().catch(() => null);
				finishLargeLoad = await startLargeLoad(cacheStat);
				if (!this.#tab) return;
				value = helpers.hasMemoryToOpen(cacheStat)
					? await readBackup(cacheFs)
					: null;
				if (!this.#tab) return;
				// Failing would close the tab, and its backup of unsaved edits with it.
				if (value === null) {
					this.#setLoadError(strings["error-no-memory"]);
					toast(strings["error-no-memory"]);
					return;
				}
			}
			if (!this.#tab) return;
			this.#hasCache = cacheExists;

			// An uncached tab stays idle until its filesystem registers.
			if (!cacheExists && this.uri && !hasProvider(this.uri)) return;

			started = true;
			this.loading = true;
			this.markChanged = false;
			this.#setRemoteLoading(true);
			this.#emit("loadstart", createFileEvent(this));
			if (!this.#tab) return;
			let file = null;
			let loadedMtime = this.savedMtime;
			let loadedEol = null;
			let savedDoc = null;

			if (!cacheExists && isTransportFile) {
				file = fsOperation(this.uri);
				let transportCache = null;
				try {
					const localName = file?.localName;
					if (localName) {
						transportCache = fsOperation(localName);
					}
				} catch (_error) {
					// Transport cache access is optional; continue with the remote load.
				}

				const preview = await readRemoteFilePreview({
					editorCache: cacheFs,
					transportCache,
					encoding: this.encoding,
				});
				if (!this.#tab) return;

				if (preview.text !== null) {
					editorManager.emit("file-loading-preview", this, preview.text);
				}
			}

			if (!this.#tab) return;
			if (!cacheExists && this.uri) {
				file ||= fsOperation(this.uri);
				const fileExists = file.exists ? await file.exists() : true;
				if (!this.#tab) return;
				if (fileExists) {
					const stat = await file.stat?.().catch(() => null);
					// A stalled connection must not hold back the local tabs.
					if (/^(file|content):$/.test(protocol))
						finishLargeLoad = await startLargeLoad(stat);
					if (!this.#tab) return;
					loadedMtime = helpers.getStatMtime(stat);
					if (!helpers.hasMemoryToOpen(stat)) {
						throw new Error(strings["error-no-memory"]);
					}
					const diskValue = await file.readFile(this.encoding);
					loadedEol = detectEol(diskValue);
					savedDoc = EditorState.create({ doc: diskValue }).doc;
					value = diskValue;
				} else {
					window.log("error", "unable to load file");
					throw new Error("Unable to load file");
				}
			}

			if (!this.#tab) return;
			const isUnsaved = this.isUnsaved;
			this.markChanged = false;
			this.session = restoreSessionSelection(
				EditorState.create({ doc: value }),
				cursorPos,
			);
			this.restoredSelection = null;
			this.__cmSessionReady = false;
			this.__cmLanguageReady = false;
			this.__cmLanguageSignature = null;
			if (cacheExists) {
				// Recovery data is the document, not a newly verified disk snapshot.
				this.#savedDoc = isUnsaved ? null : this.#rawSession.doc;
			} else {
				this.markLoaded({
					mtime: loadedMtime,
					isUnsaved,
					savedDoc,
					eol: loadedEol ?? detectEol(value),
				});
			}
			this.#loadOptions = null;
			this.markChanged = true;
			this.loaded = true;
			this.loading = false;
			if (!cacheExists) void this.scheduleCacheWrite(0);

			const { activeFile, emit } = editorManager;
			const pane = editorManager.getFilePane?.(this);
			const isActiveInPane = pane?.activeFile?.id === this.id;
			if (isActiveInPane || activeFile?.id === this.id) {
				this.setReadOnly(editable === false);
				emit("file-loaded", this);
			}

			setTimeout(() => {
				if (this.#tab) this.#emit("load", createFileEvent(this));
			}, 0);
		} catch (error) {
			if (!this.#tab) return;
			this.#emit("loaderror", createFileEvent(this));
			this.remove(false, { ignorePinned: true });
			toast(`Unable to load: ${this.filename}`);
			window.log("error", "Unable to load: " + this.filename);
			window.log("error", error);
		} finally {
			finishLargeLoad?.();
			this.loading = false;
			if (started && this.#tab) {
				this.#setRemoteLoading(false);
				this.#emit("loadend", createFileEvent(this));
			}
		}
	}

	/** Shows why the tab is still unloaded in place of the loading placeholder. */
	#setLoadError(message) {
		if (this.loadError === message) return;
		this.loadError = message;
		editorManager.emit("file-load-error", this);
	}

	#setRemoteLoading(loading) {
		if (!this.#tab) return;

		this.#tab.classList.toggle("loading", loading);
		if (loading) {
			this.#tab.setAttribute("aria-busy", "true");
		} else {
			this.#tab.removeAttribute("aria-busy");
		}
	}

	// TODO: Implement CodeMirror equivalents for folding and scroll events
	// static #onfold(e) {
	// 	editorManager.editor._emit("fold", e);
	// }

	// static #onscrolltop(e) {
	// 	editorManager.editor._emit("scrolltop", e);
	// }

	// static #onscrollleft(e) {
	// 	editorManager.editor._emit("scrollleft", e);
	// }

	#save(as, automatic = false) {
		if (!this.canSave) return Promise.resolve(false);
		if (this.#pendingSave) return this.#pendingSave;
		// Set the promise before dispatch so re-entrant requests also share it.
		this.#pendingSave = Promise.resolve()
			.then(() => (this.canSave ? this.#dispatchSave(as, automatic) : false))
			.finally(() => {
				this.#pendingSave = null;
			});
		return this.#pendingSave;
	}

	#dispatchSave(as, automatic) {
		const event = new SaveFileEvent(this, as);
		try {
			this.#emit("save", event);
		} catch (error) {
			// A later observer can fail after a handler has supplied a promise.
			event.response?.catch(() => {});
			return Promise.reject(error);
		} finally {
			event.finishDispatch();
		}
		if (event.response)
			return event.response.then((saved) => {
				if (!saved || !this.#tab) return false;
				editorManager.onupdate("save-file");
				editorManager.emit("update", "save-file");
				editorManager.emit("save-file", this);
				return true;
			});
		if (event.defaultPrevented || this.type !== "editor")
			return Promise.resolve(false);
		const save = () =>
			saveFile(this, as, { automatic, savedDoc: this.#savedDoc });
		const cacheWrite = this.flushCacheWrite();
		// Writing a large file twice at once can run out of memory.
		const isLarge = this.session?.doc?.length > LARGE_DOC_LENGTH;
		return Promise.all([
			isLarge ? cacheWrite.then(() => (this.#tab ? save() : false)) : save(),
			cacheWrite,
		]).then(([saved]) => saved === true);
	}

	#run(file) {
		const event = createFileEvent(this);
		this.#emit("run", event);
		if (event.defaultPrevented) return;
		void runLazily(false, appSettings.value.previewMode, file);
	}

	#updateTab() {
		if (!this.#tab) return;

		if (this.#isUnsaved) {
			this.tab.classList.add("notice");
		} else {
			this.tab.classList.remove("notice");
		}

		this.tab.classList.toggle("pinned", this.#pinned);
		this.#tab.tail(this.#createTabTail());
	}

	/**
	 * Setup CodeMirror EditorState for the file
	 */
	#setupSession() {
		if (this.type !== "editor") return;
		// CodeMirror configuration will be handled in the EditorView
		// Store settings for when the editor view is created
		this.editorSettings = {
			tabSize: appSettings.value.tabSize,
			softTab: appSettings.value.softTab,
			textWrap: appSettings.value.textWrap,
		};
	}

	#destroy() {
		this.#emit("close", createFileEvent(this));
		appSettings.off("update:openFileListPos", this.#onFilePosChange);
		if (this.#cacheWriteTimer) {
			clearTimeout(this.#cacheWriteTimer);
			this.#cacheWriteTimer = null;
		}
		this.#savedDoc = null;
		if (this.type === "editor") {
			void Promise.resolve(this.#cacheWritePromise).then(() =>
				this.#removeCache(),
			);
			// CodeMirror EditorState doesn't need explicit cleanup
			this.session = null;
		} else if (this.content) {
			this.content.remove();
		}

		this.#tab.remove();
		this.#tab = null;
	}

	#showNoAppError() {
		toast(strings["no app found to handle this file"]);
	}

	#createTabTail() {
		if (!this.#pinned) {
			return tag("span", {
				className: "icon cancel",
				dataset: {
					action: "close-file",
				},
			});
		}

		return tag("span", {
			className: "icon pin",
			title: strings["unpin tab"] || "Unpin tab",
			dataset: {
				action: "toggle-pin",
			},
		});
	}

	#getTitle() {
		// Use custom title function if provided
		if (this.#customTitleFn) {
			return this.#customTitleFn();
		}

		let text = this.location || this.uri;

		if (text && !this.readOnly) {
			text = helpers.getVirtualPath(text);
			if (text.length > 30) text = "..." + text.slice(text.length - 27);
		} else if (this.readOnly) {
			text = strings["read only"];
		} else if (this.deletedFile) {
			text = strings["deleted file"];
		} else {
			text = strings["new file"];
		}
		return text;
	}

	/**
	 * Emits an event
	 * @param {FileEvents} eventName
	 * @param {FileEvent} event
	 */
	#emit(eventName, event) {
		this[`on${eventName}`]?.(event);
		if (!event.BUBBLING_PHASE) return;
		this.#events[eventName]?.some((fn) => {
			fn(event);
			return !event.BUBBLING_PHASE;
		});
	}
}

/**
 *
 * @param {MouseEvent} e
 * @returns
 */
function tabOnclick(e) {
	e.preventDefault();
	const { action } = e.target.dataset;
	if (action === "close-file") {
		this.remove();
		return;
	}
	if (action === "toggle-pin") {
		this.togglePinned();
		return;
	}
	this.makeActive();
}

/** @returns {Promise<string|null>} null when the backup doesn't fit in memory. */
async function readBackup(cacheFs) {
	try {
		return await cacheFs.readFile("utf-8");
	} catch (error) {
		if (helpers.isMemoryError(error)) return null;
		throw error;
	}
}

/**
 * Large files load one at a time, so the memory check of each one sees what
 * the ones before it have used.
 * @param {{length?: number, size?: number}} [stat]
 * @returns {Promise<(() => void)|null>} Lets the next large file load.
 */
async function startLargeLoad(stat) {
	if (!helpers.isLargeFile(stat)) return null;
	const previousLoad = lastLargeLoad;
	let finish;
	lastLargeLoad = new Promise((resolve) => {
		finish = resolve;
	});
	await previousLoad;
	return finish;
}

function createFileEvent(file) {
	return new FileEvent(file);
}

class FileEvent {
	#bubblingPhase = true;
	#defaultPrevented = false;
	target;
	constructor(file) {
		this.target = file;
	}
	stopPropagation() {
		this.#bubblingPhase = false;
	}
	preventDefault() {
		this.#defaultPrevented = true;
	}
	get BUBBLING_PHASE() {
		return this.#bubblingPhase;
	}
	get defaultPrevented() {
		return this.#defaultPrevented;
	}
}

class SaveFileEvent extends FileEvent {
	#dispatching = true;
	#response;
	saveAs;
	constructor(file, saveAs) {
		super(file);
		this.saveAs = saveAs;
	}
	/** Claim this save synchronously; resolve true only after a successful write. */
	respondWith(result) {
		if (!this.#dispatching || this.#response)
			throw new Error("respondWith must be called once during the save event.");
		this.preventDefault();
		this.#response = Promise.resolve(result).then((saved) => saved === true);
	}
	get response() {
		return this.#response;
	}
	finishDispatch() {
		this.#dispatching = false;
	}
}
