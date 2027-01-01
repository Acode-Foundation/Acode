import fsOperation from "fileSystem";
import * as cmCommands from "@codemirror/commands";
import {
	cursorCharLeft,
	cursorCharRight,
	cursorDocEnd,
	cursorDocStart,
	cursorGroupLeft,
	cursorGroupRight,
	cursorLineDown,
	cursorLineEnd,
	cursorLineStart,
	cursorLineUp,
	cursorMatchingBracket,
	cursorPageDown,
	cursorPageUp,
	deleteCharBackward,
	deleteCharForward,
	deleteGroupBackward,
	deleteGroupForward,
	deleteLineBoundaryForward,
	deleteToLineEnd,
	deleteToLineStart,
	indentLess,
	indentMore,
	indentSelection,
	insertBlankLine,
	insertNewlineAndIndent,
	lineComment,
	lineUncomment,
	redo,
	selectAll,
	selectCharLeft,
	selectCharRight,
	selectDocEnd,
	selectDocStart,
	selectGroupLeft,
	selectGroupRight,
	selectLine,
	selectLineDown,
	selectLineEnd,
	selectLineStart,
	selectLineUp,
	selectMatchingBracket,
	selectPageDown,
	selectPageUp,
	simplifySelection,
	toggleBlockComment,
	toggleLineComment,
	undo,
} from "@codemirror/commands";
import {
	foldCode,
	indentUnit as indentUnitFacet,
	unfoldCode,
} from "@codemirror/language";
import {
	closeLintPanel,
	forceLinting,
	nextDiagnostic,
	openLintPanel,
	previousDiagnostic,
} from "@codemirror/lint";
import {
	selectNextOccurrence,
	selectSelectionMatches,
} from "@codemirror/search";
import { Compartment, EditorSelection } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { focusEditorIfEditable } from "cm/editorReadOnly";
import {
	copyLineDownFoldAware,
	copyLineUpFoldAware,
	deleteLineFoldAware,
	moveLineDownFoldAware,
	moveLineUpFoldAware,
} from "cm/foldAwareLineCommands";
import { foldAllCodeBlocks, unfoldAllCodeBlocks } from "cm/foldingCommands";
import {
	canonicalizeKeyBinding,
	canStartChord,
	keyBindingsConflict,
	toCodeMirrorKey,
} from "cm/keyBindingUtils";
import { getLoadedLspClient, getLspPlugin } from "cm/lsp/clientLoader";
import toast from "components/toast";
import prompt from "dialogs/prompt";
import actions from "handlers/quickTools";
import keyBindings, {
	APP_KEY_BINDING_NAMES,
	CODEMIRROR_COMMAND_NAMES,
} from "lib/keyBindings";
import platform from "lib/platform";
import settings from "lib/settings";
import areEqual from "utils/areEqual";
import Url from "utils/Url";

const commandKeymapCompartment = new Compartment();

/**
 * @typedef {import("@codemirror/view").EditorView} EditorView
 */

/**
 * @typedef {{
 *  name: string;
 *  description?: string;
 *  readOnly?: boolean;
 *  run: (view?: EditorView | null) => boolean | void;
 *  requiresView?: boolean;
 *  defaultDescription?: string;
 *  defaultKey?: string | null;
 *  key?: string | null;
 *  isExternal?: boolean;
 * }} CommandEntry
 */

/**
 * @typedef {{
 *  name: string;
 *  description: string;
 *  defaultKey: string | null;
 *  editorOnly: boolean;
 *  isPlugin: boolean;
 *  shortcuts: {key: string, shadowedBy: string | null}[];
 * }} CommandKeyBinding
 */

/** @type {Map<string, CommandEntry>} */
const commandMap = new Map();

/** @type {Record<string, any>} */
let resolvedKeyBindings = keyBindings;

/** @type {Record<string, any>} */
let cachedResolvedKeyBindings = {};

/** @type {Record<string, any>} */
let cachedEffectiveKeyBindings = {};

/** @type {{key: string, command: string, shadowedBy: string}[]} */
let cachedKeyBindingConflicts = [];

/** @type {Map<string, Map<string, string>>} command name -> lost key -> owner */
let cachedShadowedKeys = new Map();

let resolvedKeyBindingsVersion = 0;

/** @type {Set<() => void>} */
const keyBindingListeners = new Set();
const commandListeners = new Set();

/** Settles once every key binding edit made so far is on disk and applied. */
let keyBindingsSaved = Promise.resolve();

/** @type {import("@codemirror/state").Extension} */
let cachedKeymapExtension = [];

/** @type {Set<EditorView>} */
const commandViews = new Set();

/**
 * Commands are often registered in bursts (a plugin adding several at once),
 * so the keymap is rebuilt lazily on the next read instead of per command.
 */
let keymapDirty = true;

/** @type {Set<EditorView>} views waiting for the updated keymap */
const pendingKeymapViews = new Set();
let keymapRefreshScheduled = false;

const CODEMIRROR_COMMAND_ENTRIES = Object.entries(cmCommands).filter(
	([name, value]) =>
		typeof value === "function" && CODEMIRROR_COMMAND_NAMES.has(name),
);

const CODEMIRROR_COMMAND_MAP = new Map(
	CODEMIRROR_COMMAND_ENTRIES.map(([name, fn]) => [name, fn]),
);

registerCoreCommands();
registerLspCommands();
registerLintCommands();
registerCommandsFromKeyBindings();

function registerCoreCommands() {
	addCommand({
		name: "focusEditor",
		description: "Focus editor",
		readOnly: true,
		requiresView: false,
		run(view) {
			const resolvedView = resolveView(view);
			if (resolvedView) focusEditorIfEditable(resolvedView);
			return true;
		},
	});
	addCommand({
		name: "findFile",
		description: "Find file in workspace",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("find-file");
			return true;
		},
	});
	addCommand({
		name: "closeCurrentTab",
		description: "Close current tab",
		readOnly: false,
		requiresView: false,
		run() {
			acode.exec("close-current-tab");
			return true;
		},
	});
	addCommand({
		name: "newPane",
		description: "Create new editor pane",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("new-pane");
			return true;
		},
	});
	addCommand({
		name: "moveTabToNewPane",
		description: "Move current tab to new pane",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("move-tab-to-new-pane");
			return true;
		},
	});
	addCommand({
		name: "closePane",
		description: "Close active editor pane",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("close-pane");
			return true;
		},
	});
	addCommand({
		name: "focusNextPane",
		description: "Focus next editor pane",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("focus-next-pane");
			return true;
		},
	});
	addCommand({
		name: "focusPreviousPane",
		description: "Focus previous editor pane",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("focus-previous-pane");
			return true;
		},
	});
	addCommand({
		name: "closeAllTabs",
		description: "Close all tabs",
		readOnly: false,
		requiresView: false,
		run() {
			acode.exec("close-all-tabs");
			return true;
		},
	});
	addCommand({
		name: "togglePinnedTab",
		description: "Pin or unpin current tab",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("toggle-pin-tab");
			return true;
		},
	});
	addCommand({
		name: "newFile",
		description: "Create new file",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("new-file");
			return true;
		},
	});
	addCommand({
		name: "openFile",
		description: "Open a file",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open-file");
			return true;
		},
	});
	addCommand({
		name: "openFolder",
		description: "Open a folder",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open-folder");
			return true;
		},
	});
	addCommand({
		name: "saveFile",
		description: "Save current file",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("save");
			return true;
		},
	});
	addCommand({
		name: "saveFileAs",
		description: "Save as current file",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("save-as");
			return true;
		},
	});
	addCommand({
		name: "saveAllChanges",
		description: "Save all changes",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("save-all-changes");
			return true;
		},
	});
	addCommand({
		name: "nextFile",
		description: "Open next file tab",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("next-file");
			return true;
		},
	});
	addCommand({
		name: "prevFile",
		description: "Open previous file tab",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("prev-file");
			return true;
		},
	});
	addCommand({
		name: "nextFileHistory",
		description: "Open next file tab from history",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("next-file-history");
			return true;
		},
	});
	addCommand({
		name: "prevFileHistory",
		description: "Open previous file tab from history",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("prev-file-history");
			return true;
		},
	});
	addCommand({
		name: "showSettingsMenu",
		description: "Show settings menu",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open", "settings");
			return true;
		},
	});
	addCommand({
		name: "renameFile",
		description: "Rename active file",
		readOnly: true,
		requiresView: false,
		run() {
			if (isPageActive()) return false;
			acode.exec("rename");
			return true;
		},
	});
	addCommand({
		name: "run",
		description: "Preview HTML and MarkDown",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("run");
			return true;
		},
	});
	addCommand({
		name: "openInAppBrowser",
		description: "Open In-App Browser",
		readOnly: true,
		requiresView: false,
		run: openInAppBrowserCommand,
	});
	addCommand({
		name: "toggleFullscreen",
		description: "Toggle full screen mode",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("toggle-fullscreen");
			return true;
		},
	});
	addCommand({
		name: "toggleSidebar",
		description: "Toggle sidebar",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("toggle-sidebar");
			return true;
		},
	});
	addCommand({
		name: "toggleMenu",
		description: "Toggle main menu",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("toggle-menu");
			return true;
		},
	});
	addCommand({
		name: "toggleEditMenu",
		description: "Toggle edit menu",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("toggle-editmenu");
			return true;
		},
	});
	addCommand({
		name: "selectall",
		description: "Select all",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectAll(resolvedView);
		},
	});
	addCommand({
		name: "gotoline",
		description: "Go to line...",
		readOnly: true,
		requiresView: false,
		run() {
			if (isPageActive()) return false;
			acode.exec("goto");
			return true;
		},
	});
	addCommand({
		name: "find",
		description: "Find",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("find");
			return true;
		},
	});
	addCommand({
		name: "copy",
		description: "Copy",
		readOnly: true,
		requiresView: true,
		run: copyCommand,
	});
	addCommand({
		name: "cut",
		description: "Cut",
		readOnly: false,
		requiresView: true,
		run: cutCommand,
	});
	addCommand({
		name: "paste",
		description: "Paste",
		readOnly: false,
		requiresView: true,
		run: pasteCommand,
	});

	addCommand({
		name: "share",
		description: "Share",
		readOnly: true,
		requiresView: true,
		run: shareCommand,
	});
	addCommand({
		name: "problems",
		description: "Show errors and warnings",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open", "problems");
			return true;
		},
	});
	addCommand({
		name: "replace",
		description: "Replace",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("replace");
			return true;
		},
	});
	addCommand({
		name: "openCommandPalette",
		description: "Open command palette",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("command-palette");
			return true;
		},
	});
	addCommand({
		name: "modeSelect",
		description: "Change language mode...",
		readOnly: true,
		requiresView: false,
		run() {
			if (isPageActive()) return false;
			acode.exec("syntax");
			return true;
		},
	});
	addCommand({
		name: "toggleQuickTools",
		description: "Toggle quick tools",
		readOnly: true,
		requiresView: false,
		run() {
			actions("toggle");
			return true;
		},
	});
	addCommand({
		name: "selectWord",
		description: "Select current word",
		readOnly: false,
		requiresView: true,
		run: selectWordCommand,
	});
	addCommand({
		name: "selectMoreAfter",
		description: "Select next occurrence",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectNextOccurrence(resolvedView);
		},
	});
	addCommand({
		name: "findAll",
		description: "Select all occurrences",
		readOnly: true,
		requiresView: true,
		run: findAllCommand,
	});
	addCommand({
		name: "openLogFile",
		description: "Open Log File",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open-log-file");
			return true;
		},
	});
	addCommand({
		name: "increaseUiZoom",
		description: "Increase UI zoom",
		readOnly: true,
		requiresView: false,
		run: () => adjustUiZoom(10),
	});
	addCommand({
		name: "decreaseUiZoom",
		description: "Decrease UI zoom",
		readOnly: true,
		requiresView: false,
		run: () => adjustUiZoom(-10),
	});
	addCommand({
		name: "increaseFontSize",
		description: "Increase editor font size",
		readOnly: true,
		requiresView: false,
		run: () => adjustFontSize(1),
	});
	addCommand({
		name: "decreaseFontSize",
		description: "Decrease editor font size",
		readOnly: true,
		requiresView: false,
		run: () => adjustFontSize(-1),
	});
	addCommand({
		name: "openPluginsPage",
		description: "Open Plugins Page",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open", "plugins");
			return true;
		},
	});
	addCommand({
		name: "addLauncherApp",
		description: "Add App to Sidebar",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("new-launcher-app");
			return true;
		},
	});
	addCommand({
		name: "openFileExplorer",
		description: "File Explorer",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("open", "file_browser");
			return true;
		},
	});
	addCommand({
		name: "copyDeviceInfo",
		description: "Copy Device info",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("copy-device-info");
			return true;
		},
	});
	addCommand({
		name: "changeAppTheme",
		description: "Change App Theme",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("change-app-theme");
			return true;
		},
	});
	addCommand({
		name: "changeEditorTheme",
		description: "Change Editor Theme",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("change-editor-theme");
			return true;
		},
	});
	if (platform.localExecution)
		addCommand({
			name: "openTerminal",
			description: "Open Terminal",
			readOnly: true,
			requiresView: false,
			run() {
				acode.exec("new-terminal");
				return true;
			},
		});
	addCommand({
		name: "acode:showWelcome",
		description: "Show Welcome",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("welcome");
			return true;
		},
	});
	addCommand({
		name: "run-tests",
		description: "Run Tests",
		key: "Ctrl-Shift-T",
		readOnly: true,
		requiresView: false,
		run() {
			acode.exec("run-tests");
			return true;
		},
	});
	addCommand({
		name: "dev:openInspector",
		description: "Open Inspector",
		run() {
			acode.exec("open-inspector");
			return true;
		},
		readOnly: true,
		requiresView: false,
	});
	addCommand({
		name: "dev:toggleDevTools",
		description: "Toggle Developer Tools",
		run() {
			acode.exec("toggle-inspector");
			return true;
		},
		readOnly: true,
		requiresView: false,
		key: "Ctrl-Shift-I",
	});

	// Additional editor-centric helpers mapped to CodeMirror primitives that have existing key bindings in defaults.
	addCommand({
		name: "duplicateSelection",
		description: "Duplicate selection",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return copyLineDownFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "copylinesdown",
		description: "Copy lines down",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return copyLineDownFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "copylinesup",
		description: "Copy lines up",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return copyLineUpFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "movelinesdown",
		description: "Move lines down",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return moveLineDownFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "movelinesup",
		description: "Move lines up",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return moveLineUpFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "removeline",
		description: "Remove line",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return deleteLineFoldAware(resolvedView);
		},
	});
	addCommand({
		name: "insertlineafter",
		description: "Insert line after",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return insertBlankLine(resolvedView);
		},
	});
	addCommand({
		name: "selectline",
		description: "Select line",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectLine(resolvedView);
		},
	});
	addCommand({
		name: "selectlinesdown",
		description: "Select line down",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectLineDown(resolvedView);
		},
	});
	addCommand({
		name: "selectlinesup",
		description: "Select line up",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectLineUp(resolvedView);
		},
	});
	addCommand({
		name: "selectlinestart",
		description: "Select line start",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectLineStart(resolvedView);
		},
	});
	addCommand({
		name: "selectlineend",
		description: "Select line end",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return selectLineEnd(resolvedView);
		},
	});
	addCommand({
		name: "indent",
		description: "Indent",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			const { state } = resolvedView;
			const hasSelection = state.selection.ranges.some((range) => !range.empty);
			if (hasSelection) {
				return indentMore(resolvedView);
			}
			const indentString =
				state.facet(indentUnitFacet) ||
				(settings?.value?.softTab
					? " ".repeat(Math.max(1, Number(settings?.value?.tabSize) || 2))
					: "\t");
			const insert = indentString && indentString.length ? indentString : "\t";
			resolvedView.dispatch(
				state.changeByRange((range) => ({
					changes: { from: range.from, to: range.to, insert },
					range: EditorSelection.cursor(range.from + insert.length),
				})),
			);
			return true;
		},
	});
	addCommand({
		name: "outdent",
		description: "Outdent",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return indentLess(resolvedView);
		},
	});
	addCommand({
		name: "indentselection",
		description: "Indent selection",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return indentSelection(resolvedView);
		},
	});
	addCommand({
		name: "newline",
		description: "Insert newline",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return insertNewlineAndIndent(resolvedView);
		},
	});
	addCommand({
		name: "joinlines",
		description: "Join lines",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return deleteLineBoundaryForward(resolvedView);
		},
	});
	addCommand({
		name: "deletetolinestart",
		description: "Delete to line start",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return deleteToLineStart(resolvedView);
		},
	});
	addCommand({
		name: "deletetolineend",
		description: "Delete to line end",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return deleteToLineEnd(resolvedView);
		},
	});
	addCommand({
		name: "togglecomment",
		description: "Toggle comment",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return toggleLineComment(resolvedView);
		},
	});
	addCommand({
		name: "comment",
		description: "Add line comment",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return lineComment(resolvedView);
		},
	});
	addCommand({
		name: "uncomment",
		description: "Remove line comment",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return lineUncomment(resolvedView);
		},
	});
	addCommand({
		name: "toggleBlockComment",
		description: "Toggle block comment",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return toggleBlockComment(resolvedView);
		},
	});
	addCommand({
		name: "undo",
		description: "Undo",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return undo(resolvedView);
		},
	});
	addCommand({
		name: "redo",
		description: "Redo",
		readOnly: false,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return redo(resolvedView);
		},
	});
	addCommand({
		name: "simplifySelection",
		description: "Simplify selection",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return simplifySelection(resolvedView);
		},
	});
	addCommand({
		name: "foldCode",
		description: "Fold the Lines that are selected (if possible)",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return foldCode(resolvedView);
		},
	});
	addCommand({
		name: "unfoldCode",
		description: "Unfold folded ranges on selected lines.",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return unfoldCode(resolvedView);
		},
	});
	addCommand({
		name: "foldAll",
		description:
			"Fold all - top-level ranges usually depends on the syntax tree. It may not work reliably if the document isn't fully parsed (e.g., just initialized or too large to parse completely)",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return foldAllCodeBlocks(resolvedView);
		},
	});
	addCommand({
		name: "unfoldAll",
		description: "Unfold all folded code.",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return unfoldAllCodeBlocks(resolvedView);
		},
	});
}

function registerLspCommands() {
	addCommand({
		name: "formatDocument",
		description: "Format document (Language Server)",
		readOnly: false,
		requiresView: true,
		run: runLspCommand("formatDocument"),
	});
	addCommand({
		name: "renameSymbol",
		description: "Rename symbol (Language Server)",
		readOnly: false,
		requiresView: true,
		run: runLspCommand("renameSymbol"),
	});
	addCommand({
		name: "showSignatureHelp",
		description: "Show signature help",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("showSignatureHelp"),
	});
	addCommand({
		name: "nextSignature",
		description: "Next signature",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("nextSignature", { silentOnMissing: true }),
	});
	addCommand({
		name: "prevSignature",
		description: "Previous signature",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("prevSignature", { silentOnMissing: true }),
	});
	addCommand({
		name: "jumpToDefinition",
		description: "Go to definition (Language Server)",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("jumpToDefinition"),
	});
	addCommand({
		name: "jumpToDeclaration",
		description: "Go to declaration (Language Server)",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("jumpToDeclaration"),
	});
	addCommand({
		name: "jumpToTypeDefinition",
		description: "Go to type definition (Language Server)",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("jumpToTypeDefinition"),
	});
	addCommand({
		name: "jumpToImplementation",
		description: "Go to implementation (Language Server)",
		readOnly: true,
		requiresView: true,
		run: runLspCommand("jumpToImplementation"),
	});
	addCommand({
		name: "findReferences",
		description: "Find all references (Language Server)",
		readOnly: true,
		requiresView: true,
		async run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			if (!getLspPlugin(resolvedView)) {
				notifyLspUnavailable();
				return false;
			}
			return getLoadedLspClient().findAllReferences(resolvedView);
		},
	});
	addCommand({
		name: "closeReferencePanel",
		description: "Close references panel",
		readOnly: true,
		requiresView: false,
		run() {
			// The panel can only be open once the client has loaded.
			return getLoadedLspClient()?.closeReferencesPanel() ?? false;
		},
	});
	addCommand({
		name: "findReferencesInTab",
		description: "Find all references in new tab (Language Server)",
		readOnly: true,
		requiresView: true,
		async run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			if (!getLspPlugin(resolvedView)) {
				notifyLspUnavailable();
				return false;
			}
			return getLoadedLspClient().findAllReferencesInTab(resolvedView);
		},
	});
	addCommand({
		name: "restartAllLspServers",
		description: "Restart all running LSP servers",
		readOnly: true,
		requiresView: false,
		async run() {
			const clientManager = getLoadedLspClient()?.clientManager;
			const activeClients = clientManager?.getActiveClients() ?? [];
			if (!activeClients.length) {
				toast("No LSP servers are currently running");
				return true;
			}
			const count = activeClients.length;
			toast(`Restarting ${count} LSP server${count > 1 ? "s" : ""}...`);

			// Dispose all clients (also clears diagnostics)
			await clientManager.dispose();

			// Trigger reconnect for active file
			editorManager?.restartLsp?.();
			return true;
		},
	});
	addCommand({
		name: "stopAllLspServers",
		description: "Stop all running LSP servers",
		readOnly: true,
		requiresView: false,
		async run() {
			const clientManager = getLoadedLspClient()?.clientManager;
			const activeClients = clientManager?.getActiveClients() ?? [];
			if (!activeClients.length) {
				toast("No LSP servers are currently running");
				return true;
			}
			const count = activeClients.length;

			// Dispose all clients
			await clientManager.dispose();
			toast(`Stopped ${count} LSP server${count > 1 ? "s" : ""}`);
			return true;
		},
	});
	addCommand({
		name: "documentSymbols",
		description: "Go to Symbol in Document...",
		readOnly: true,
		requiresView: true,
		async run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			const { showDocumentSymbols } = await import("components/symbolsPanel");
			return showDocumentSymbols(resolvedView);
		},
	});
}

function registerLintCommands() {
	addCommand({
		name: "openLintPanel",
		description: "Open lint panel",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return openLintPanel(resolvedView);
		},
	});
	addCommand({
		name: "closeLintPanel",
		description: "Close lint panel",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return closeLintPanel(resolvedView);
		},
	});
	addCommand({
		name: "nextDiagnostic",
		description: "Go to next diagnostic",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return nextDiagnostic(resolvedView);
		},
	});
	addCommand({
		name: "previousDiagnostic",
		description: "Go to previous diagnostic",
		readOnly: true,
		requiresView: true,
		run(view) {
			const resolvedView = resolveView(view);
			if (!resolvedView) return false;
			return previousDiagnostic(resolvedView);
		},
	});
}

function registerCommandsFromKeyBindings() {
	Object.entries(keyBindings).forEach(([name, binding]) => {
		if (commandMap.has(name)) return;
		const description = binding?.description || humanizeCommandName(name);
		const readOnly = binding?.readOnly ?? false;
		const requiresView = !!binding?.editorOnly;
		const commandFn = CODEMIRROR_COMMAND_MAP.get(name);

		if (binding?.action) {
			addCommand({
				name,
				description,
				readOnly,
				requiresView,
				run(view) {
					try {
						if (requiresView) {
							const resolvedView = resolveView(view);
							if (!resolvedView) return false;
						}
						acode.exec(binding.action);
						return true;
					} catch (error) {
						console.error(`Failed to execute action ${binding.action}`, error);
						return false;
					}
				},
			});
			return;
		}

		if (commandFn) {
			addCommand({
				name,
				description,
				readOnly,
				requiresView: true,
				run(view) {
					const resolvedView = resolveView(view);
					if (!resolvedView) return false;
					return commandFn(resolvedView);
				},
			});
		}
	});
}

function addCommand(entry) {
	const command = {
		...entry,
		defaultDescription: entry.description || entry.name,
		defaultKey: entry.key ?? null,
		key: entry.key ?? null,
	};
	commandMap.set(entry.name, command);
}

function resolveView(view) {
	return view || editorManager?.editor || null;
}

function notifyLspUnavailable() {
	toast?.("Language server not available");
}

function runLspCommand(commandName, options = {}) {
	return (view) => {
		const resolvedView = resolveView(view);
		if (!resolvedView) return false;
		// Without a loaded client no editor has a language server attached.
		if (!getLspPlugin(resolvedView)) {
			if (!options?.silentOnMissing) {
				notifyLspUnavailable();
			}
			return false;
		}
		const result = getLoadedLspClient()[commandName](resolvedView);
		return result !== false;
	};
}

function humanizeCommandName(name) {
	return name
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/_/g, " ")
		.replace(/^./, (char) => char.toUpperCase());
}

function copyCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;
	const { state } = resolvedView;
	const texts = state.selection.ranges.map((range) => {
		if (range.empty) {
			const line = state.doc.lineAt(range.head);
			return state.doc.sliceString(line.from, line.to);
		}
		return state.doc.sliceString(range.from, range.to);
	});
	const textToCopy = texts.join("\n");
	Bridge.clipboard.copy(textToCopy);
	notifyCopied();
	return true;
}

// Android shows its own clipboard confirmation; iOS shows nothing.
function notifyCopied() {
	if (!platform.isIOS) return;
	toast(globalThis.strings?.["copied to clipboard"] || "Copied to clipboard");
}

function cutCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;
	const { state } = resolvedView;
	const ranges = state.selection.ranges;
	const segments = [];
	let changes = [];
	ranges.forEach((range) => {
		if (range.empty) {
			const line = state.doc.lineAt(range.head);
			segments.push(state.doc.sliceString(line.from, line.to));
			changes.push({ from: line.from, to: line.to, insert: "" });
			return;
		}
		segments.push(state.doc.sliceString(range.from, range.to));
		changes.push({ from: range.from, to: range.to, insert: "" });
	});
	Bridge.clipboard.copy(segments.join("\n"));
	notifyCopied();
	resolvedView.dispatch({
		changes,
		selection: EditorSelection.single(
			changes[0]?.from ?? state.selection.main.from,
		),
	});
	return true;
}

function pasteCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;
	Bridge.clipboard.paste((text = "") => {
		// replaceSelection measures the inserted text after line-ending
		// normalization, so CRLF clipboard text can't push the cursor past
		// the end of the document.
		resolvedView.dispatch(resolvedView.state.replaceSelection(String(text)), {
			userEvent: "input.paste",
		});
	});
	return true;
}

function shareCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;

	const { state } = resolvedView;
	const ranges = state.selection.ranges;
	const segments = [];

	ranges.forEach((range) => {
		if (range.empty) {
			const line = state.doc.lineAt(range.head);
			segments.push(state.doc.sliceString(line.from, line.to));
			return;
		}

		segments.push(state.doc.sliceString(range.from, range.to));
	});

	const textToShare = segments.join("\n");

	system.shareText(textToShare, console.log, console.error);

	return true;
}

function selectWordCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;
	const { state } = resolvedView;
	const ranges = state.selection.ranges.map((range) => {
		const word = state.wordAt(range.head);
		if (word) return EditorSelection.range(word.from, word.to);
		const line = state.doc.lineAt(range.head);
		return EditorSelection.range(line.from, line.to);
	});
	resolvedView.dispatch({
		selection: EditorSelection.create(ranges, state.selection.mainIndex),
	});
	return true;
}

/**
 * Like Ace's findAll: search for the main selection, or the word at the
 * cursor when nothing is selected. CodeMirror's selectSelectionMatches does
 * nothing for an empty selection or several ranges.
 */
function findAllCommand(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return false;
	const { state } = resolvedView;
	const { main } = state.selection;
	const needle = main.empty ? state.wordAt(main.head) : main;
	if (!needle) return false;
	if (main.empty || state.selection.ranges.length > 1) {
		resolvedView.dispatch({
			selection: EditorSelection.single(needle.from, needle.to),
		});
	}
	return selectSelectionMatches(resolvedView);
}

async function openInAppBrowserCommand() {
	const url = await prompt("Enter url", "", "url", {
		placeholder: "http://",
		match: /^https?:\/\/.+/,
	});
	if (url) acode.exec("open-inapp-browser", url);
	return true;
}

function isPageActive() {
	return editorManager.activeFile?.type === "page";
}

function adjustFontSize(delta) {
	const current = settings?.value?.fontSize || "12px";
	const numeric = Number.parseInt(current, 10) || 12;
	const next = Math.min(72, Math.max(6, numeric + delta));
	settings.value.fontSize = `${next}px`;
	settings.update(false);
	return true;
}

function adjustUiZoom(delta) {
	const current = Number(settings?.value?.uiZoom) || 100;
	const next = Math.min(160, Math.max(70, current + delta));
	settings.value.uiZoom = next;
	settings.update(false);
	return true;
}

function parseKeyString(keyString) {
	if (!keyString) return [];
	return String(keyString)
		.split("|")
		.map((combo) => combo.trim())
		.filter((combo) => toCodeMirrorKey(combo))
		.filter(isFirstSpelling);
}

/** Ctrl-J and Cmd-J are the same key press here. */
function isFirstSpelling(combo, index, combos) {
	const key = canonicalizeKeyBinding(combo);
	return (
		combos.findIndex((other) => canonicalizeKeyBinding(other) === key) === index
	);
}

function hasOwnBindingOverride(name) {
	return Object.prototype.hasOwnProperty.call(resolvedKeyBindings ?? {}, name);
}

function resolveBindingInfo(name) {
	const baseBinding = keyBindings[name] ?? null;
	if (!hasOwnBindingOverride(name)) return baseBinding;

	const override = resolvedKeyBindings?.[name];
	if (override === null) {
		return baseBinding ? { ...baseBinding, key: null } : { key: null };
	}

	if (!override || typeof override !== "object") {
		return baseBinding;
	}

	return baseBinding ? { ...baseBinding, ...override } : override;
}

function buildResolvedKeyBindingsSnapshot() {
	const bindingNames = new Set([
		...Object.keys(keyBindings),
		...Object.keys(resolvedKeyBindings ?? {}),
	]);

	return Object.fromEntries(
		Array.from(bindingNames, (name) => [name, resolveBindingInfo(name)]).filter(
			([, binding]) => binding,
		),
	);
}

/**
 * Resolve a command's effective description and key from the bindings.
 * @returns {string|null} the key source
 */
function syncCommandBinding(command, name) {
	const bindingInfo = resolveBindingInfo(name);
	command.description = bindingInfo?.description || command.defaultDescription;
	command.key =
		bindingInfo && Object.prototype.hasOwnProperty.call(bindingInfo, "key")
			? bindingInfo.key
			: (command.defaultKey ?? null);
	return command.key;
}

function invalidateKeymap() {
	keymapDirty = true;
}

function ensureKeymap() {
	if (keymapDirty) rebuildKeymap();
}

function rebuildKeymap() {
	cachedResolvedKeyBindings = buildResolvedKeyBindingsSnapshot();
	const candidates = [];
	let order = 0;
	commandMap.forEach((command, name) => {
		const keySource = syncCommandBinding(command, name);
		const combos = parseKeyString(keySource);
		combos.forEach((combo) => {
			const cmKey = toCodeMirrorKey(combo);
			const [firstKey, secondKey] = cmKey.split(" ");
			if (secondKey && !canStartChord(firstKey)) return;
			candidates.push({
				name,
				key: cmKey,
				rawKey: combo,
				order: order++,
				priority: getBindingPriority(name),
			});
		});
	});

	candidates.sort(
		(left, right) => right.priority - left.priority || left.order - right.order,
	);

	const bindings = [];
	const claimedKeys = new Map();
	const effectiveKeys = new Map();
	const conflicts = [];
	const shadowedKeys = new Map();
	for (const candidate of candidates) {
		const canonicalKey = canonicalizeKeyBinding(candidate.key);
		// First conflicting claim in insertion order, without copying the map
		// for every candidate.
		let claimed = null;
		for (const entry of claimedKeys) {
			if (keyBindingsConflict(entry[0], canonicalKey)) {
				claimed = entry;
				break;
			}
		}
		if (claimed) {
			const [claimedKey, owner] = claimed;
			if (owner !== candidate.name) {
				if (!shadowedKeys.has(candidate.name)) {
					shadowedKeys.set(candidate.name, new Map());
				}
				shadowedKeys.get(candidate.name).set(candidate.rawKey, owner);
			}
			const appCommandShadowsCodeMirrorDefault =
				APP_KEY_BINDING_NAMES.has(owner) &&
				CODEMIRROR_COMMAND_NAMES.has(candidate.name) &&
				candidate.priority === 10;
			const repeatedKeyForSameCommand =
				owner === candidate.name && claimedKey === canonicalKey;
			if (!repeatedKeyForSameCommand && !appCommandShadowsCodeMirrorDefault) {
				conflicts.push({
					key: candidate.key,
					command: candidate.name,
					shadowedBy: owner,
				});
			}
			continue;
		}

		claimedKeys.set(canonicalKey, candidate.name);
		if (!effectiveKeys.has(candidate.name)) {
			effectiveKeys.set(candidate.name, []);
		}
		effectiveKeys.get(candidate.name).push(candidate.rawKey);
		bindings.push({
			key: candidate.key,
			run: (view) => executeCommand(candidate.name, view),
			preventDefault: true,
			scope: commandMap.get(candidate.name).requiresView
				? "editor"
				: "editor app",
		});
	}

	cachedEffectiveKeyBindings = Object.fromEntries(
		Object.entries(cachedResolvedKeyBindings).map(([name, binding]) => [
			name,
			{
				...binding,
				key: effectiveKeys.get(name)?.join("|") || null,
			},
		]),
	);
	cachedKeyBindingConflicts = conflicts;
	cachedShadowedKeys = shadowedKeys;
	cachedKeymapExtension = keymap.of(bindings);
	resolvedKeyBindingsVersion += 1;
	keymapDirty = false;
	for (const listener of keyBindingListeners) listener();
}

function getBindingPriority(name) {
	if (APP_KEY_BINDING_NAMES.has(name)) return 40;
	if (!Object.prototype.hasOwnProperty.call(keyBindings, name)) return 30;

	const override = resolvedKeyBindings?.[name];
	if (
		override &&
		typeof override === "object" &&
		Object.prototype.hasOwnProperty.call(override, "key") &&
		override.key !== keyBindings[name]?.key
	) {
		return 20;
	}

	return 10;
}

function resolveCommand(name) {
	return commandMap.get(name) || null;
}

function commandRunsInReadOnly(command, view) {
	if (!view) return command.readOnly;
	return view.state?.readOnly ? !!command.readOnly : true;
}

export function executeCommand(name, view, args) {
	const command = resolveCommand(name);
	if (!command) return false;
	const targetView = command.requiresView
		? resolveView(view)
		: resolveView(view) || null;
	if (command.requiresView && !targetView) return false;
	if (!commandRunsInReadOnly(command, targetView)) return false;
	try {
		const result = command.run(targetView, args);
		return result !== false;
	} catch (error) {
		console.error(`Failed to execute command ${name}`, error);
		return false;
	}
}

export function getRegisteredCommands() {
	ensureKeymap();
	return Array.from(commandMap.values()).map((command) => ({
		name: command.name,
		description: command.description || command.defaultDescription,
		key: command.key || null,
	}));
}

export function getResolvedKeyBindings() {
	ensureKeymap();
	return cachedResolvedKeyBindings;
}

export function getEffectiveKeyBindings() {
	ensureKeymap();
	return cachedEffectiveKeyBindings;
}

export function getKeyBindingConflicts() {
	ensureKeymap();
	return cachedKeyBindingConflicts.map((conflict) => ({ ...conflict }));
}

/**
 * Every command with its shortcuts, for showing and editing them.
 * @returns {CommandKeyBinding[]}
 */
export function getCommandKeyBindings() {
	ensureKeymap();
	return Array.from(commandMap.values(), (command) => {
		const { name } = command;
		const shadowedKeys = cachedShadowedKeys.get(name);
		return {
			name,
			description: command.description || command.defaultDescription,
			defaultKey: getDefaultKey(command),
			editorOnly: isEditorOnly(command),
			isPlugin: Boolean(command.isExternal),
			shortcuts: parseKeyString(command.key).map((key) => ({
				key,
				shadowedBy: shadowedKeys?.get(key) ?? null,
			})),
		};
	});
}

/**
 * Listen for shortcuts or commands changing, from any source.
 * @param {() => void} listener
 * @returns {() => void} Stops listening
 */
export function onKeyBindingsChange(listener) {
	keyBindingListeners.add(listener);
	return () => keyBindingListeners.delete(listener);
}

/**
 * Change the shortcuts of some commands, on disk and in every open editor.
 * @param {() => Record<string, string | null>} getChanges Command name to its
 * new keys, separated by "|". It is called once earlier changes are applied. A
 * command given its default keys is no longer customized.
 */
export function updateKeyBindings(getChanges) {
	return saveKeyBindings(() => {
		const bindings = { ...resolvedKeyBindings };
		for (const [name, key] of Object.entries(getChanges())) {
			if (keyBindings[name]) {
				bindings[name] = { ...(bindings[name] ?? keyBindings[name]), key };
				continue;
			}
			const command = commandMap.get(name);
			if (command && key === getDefaultKey(command)) {
				delete bindings[name];
				continue;
			}
			bindings[name] = {
				...(bindings[name] ??
					(command && { editorOnly: isEditorOnly(command) })),
				key,
			};
		}
		return bindings;
	});
}

/** Restore every shortcut, including those of plugins, to its default. */
export function restoreDefaultKeyBindings() {
	return saveKeyBindings(() => ({ ...keyBindings }));
}

/**
 * Whether the key bindings file differs from what is in use, which is not the
 * case when it was written by this module.
 */
export async function isKeyBindingFileChanged() {
	await keyBindingsSaved;
	try {
		return !areEqual(await readKeyBindings(), resolvedKeyBindings);
	} catch (error) {
		// The shortcuts in use stay, and the file is left for the user to correct.
		console.error("Failed to read the key bindings file:", error);
		toast?.(strings["backup invalid keybindings"]);
		return false;
	}
}

export function getResolvedKeyBindingsVersion() {
	ensureKeymap();
	return resolvedKeyBindingsVersion;
}

export function getCommandKeymapExtension() {
	ensureKeymap();
	return commandKeymapCompartment.of(cachedKeymapExtension);
}

export function setKeyBindings(view) {
	return queueKeyBindingTask(async () => {
		await loadCustomKeyBindings();
		rebuildKeymap();
		applyKeymapToViews(view);
		return getKeyBindingConflicts();
	});
}

function applyKeymapToViews(view) {
	const resolvedView = resolveView(view);
	if (resolvedView) commandViews.add(resolvedView);
	for (const knownView of commandViews) {
		if (!knownView.dom?.isConnected) {
			commandViews.delete(knownView);
			continue;
		}
		applyCommandKeymap(knownView);
	}
}

function saveKeyBindings(getBindings) {
	return queueKeyBindingTask(async () => {
		await applyOutsideChanges();
		const bindings = getBindings();
		await writeKeyBindings(bindings);
		resolvedKeyBindings = bindings;
		rebuildKeymap();
		applyKeymapToViews();
	});
}

/** Loads and saves run one at a time, so that none undoes another. */
function queueKeyBindingTask(task) {
	const result = keyBindingsSaved.then(task);
	keyBindingsSaved = result.catch(() => {});
	return result;
}

/** Settings sync or the user can have written the file since it was loaded. */
async function applyOutsideChanges() {
	try {
		const bindings = await readKeyBindings();
		if (areEqual(bindings, resolvedKeyBindings)) return;
		resolvedKeyBindings = bindings;
		rebuildKeymap();
		applyKeymapToViews();
	} catch (error) {
		console.error("Saving the key bindings in use instead:", error);
	}
}

async function readKeyBindings() {
	const bindings = await fsOperation(KEYBINDING_FILE).readFile("json");
	if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) {
		throw new TypeError("Key bindings must be a JSON object");
	}
	return bindings;
}

async function writeKeyBindings(bindings) {
	const bindingsFile = fsOperation(KEYBINDING_FILE);
	const content = JSON.stringify(bindings, undefined, 2);
	if (await bindingsFile.exists()) {
		await bindingsFile.writeFile(content);
		return;
	}
	const fileName = Url.basename(KEYBINDING_FILE);
	await fsOperation(DATA_STORAGE).createFile(fileName, content);
}

function getDefaultKey({ name, defaultKey }) {
	const key = keyBindings[name] ? keyBindings[name].key : defaultKey;
	return parseKeyString(key).join("|") || null;
}

function isEditorOnly({ name, requiresView }) {
	return Boolean(keyBindings[name]?.editorOnly ?? requiresView);
}

async function loadCustomKeyBindings() {
	try {
		const bindingsFile = fsOperation(KEYBINDING_FILE);
		if (await bindingsFile.exists()) {
			const bindings = await readKeyBindings();
			let updated = false;
			Object.keys(keyBindings).forEach((key) => {
				if (!(key in bindings)) {
					bindings[key] = keyBindings[key];
					updated = true;
				}
			});
			resolvedKeyBindings = bindings;
			if (updated) {
				await bindingsFile
					.writeFile(JSON.stringify(bindings, undefined, 2))
					.catch((error) => {
						window.log?.("error", "Failed to back-fill new key bindings!");
						window.log?.("error", error);
					});
			}
		} else {
			await resetKeyBindings();
			resolvedKeyBindings = keyBindings;
		}
	} catch (error) {
		console.error("Failed to load key bindings:", error);
	}
}

async function resetKeyBindings() {
	try {
		await writeKeyBindings(keyBindings);
	} catch (error) {
		window.log?.("error", "Reset Keybinding failed!");
		window.log?.("error", error);
	}
}

export { commandKeymapCompartment };

export function registerExternalCommand(descriptor = {}) {
	const normalized = normalizeExternalCommand(descriptor);
	if (!normalized) return null;

	const { name } = normalized;
	if (commandMap.has(name)) {
		commandMap.delete(name);
	}

	addCommand(normalized);
	const stored = commandMap.get(name);
	if (stored) {
		stored.key = normalized.key ?? stored.key;
		// The returned command reflects its final binding right away.
		syncCommandBinding(stored, name);
	}

	invalidateKeymap();
	for (const listener of commandListeners) listener();
	return stored;
}

/**
 * @param {() => void} listener called after a plugin adds a command
 * @returns {() => void} a function that stops listening
 */
export function onCommandAdded(listener) {
	commandListeners.add(listener);
	return () => commandListeners.delete(listener);
}

export function removeExternalCommand(name) {
	if (!name) return false;
	const exists = commandMap.has(name);
	if (!exists) return false;
	commandMap.delete(name);
	invalidateKeymap();
	return true;
}

/**
 * Apply the current keymap to a view. Calls made in the same task are applied
 * together in a microtask, which always runs before the next key event.
 */
export function refreshCommandKeymap(view) {
	const resolvedView = resolveView(view);
	if (!resolvedView) return;
	pendingKeymapViews.add(resolvedView);
	if (keymapRefreshScheduled) return;
	keymapRefreshScheduled = true;
	Promise.resolve().then(flushKeymapRefresh);
}

/** Update a view whose restored state was saved before shortcuts changed. */
export function syncCommandKeymap(view) {
	ensureKeymap();
	if (commandKeymapCompartment.get(view.state) !== cachedKeymapExtension) {
		applyCommandKeymap(view);
	}
}

function flushKeymapRefresh() {
	keymapRefreshScheduled = false;
	const views = Array.from(pendingKeymapViews);
	pendingKeymapViews.clear();
	for (const view of views) {
		try {
			applyCommandKeymap(view);
		} catch (error) {
			console.error("Failed to apply command keymap", error);
		}
	}
}

function normalizeExternalCommand(descriptor) {
	const name =
		typeof descriptor?.name === "string" ? descriptor.name.trim() : "";
	if (!name) {
		console.warn("Command registration skipped: missing name", descriptor);
		return null;
	}
	const exec = typeof descriptor?.exec === "function" ? descriptor.exec : null;
	if (!exec) {
		console.warn(
			`Command registration skipped for "${name}": exec must be a function.`,
		);
		return null;
	}

	const requiresView = descriptor?.requiresView ?? true;
	const key = normalizeExternalKey(descriptor?.bindKey);

	return {
		name,
		description: descriptor?.description || humanizeCommandName(name),
		readOnly: descriptor?.readOnly ?? true,
		requiresView,
		key,
		isExternal: true,
		run(view, args) {
			try {
				const resolvedView = resolveView(view);
				if (requiresView && !resolvedView) return false;
				const result = exec(resolvedView || null, args);
				return result !== false;
			} catch (error) {
				console.error(`Command \"${name}\" failed`, error);
				return false;
			}
		},
	};
}

function normalizeExternalKey(bindKey) {
	if (!bindKey) return null;
	if (typeof bindKey === "string") return bindKey;
	const combos = [];
	if (typeof bindKey === "object") {
		const pushCombo = (combo) => {
			if (typeof combo === "string" && combo.trim()) combos.push(combo.trim());
		};
		pushCombo(bindKey.win);
		pushCombo(bindKey.linux);
		pushCombo(bindKey.mac);
	}
	return combos.length ? combos.join("|") : null;
}

function applyCommandKeymap(view) {
	if (!view) return;
	ensureKeymap();
	commandViews.add(view);
	view.dispatch({
		effects: commandKeymapCompartment.reconfigure(cachedKeymapExtension),
	});
}
