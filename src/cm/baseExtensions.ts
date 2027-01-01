import {
	acceptCompletion,
	closeBrackets,
	closeBracketsKeymap,
	completionKeymap,
	startCompletion,
} from "@codemirror/autocomplete";
import { history } from "@codemirror/commands";
import {
	bracketMatching,
	codeFolding as codeFoldingState,
	defaultHighlightStyle,
	foldGutter,
	indentOnInput,
	syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches } from "@codemirror/search";
import type { Extension } from "@codemirror/state";
import { EditorState, Prec } from "@codemirror/state";
import {
	crosshairCursor,
	drawSelection,
	dropCursor,
	EditorView,
	highlightActiveLine,
	highlightActiveLineGutter,
	highlightSpecialChars,
	keymap,
	rectangularSelection,
	tooltips,
} from "@codemirror/view";
import indentationFolding from "./indentationFolding";
import { canvasSyntaxWorker } from "./syntaxWorkerClient";

export interface BaseExtensionOptions {
	autoIndent?: boolean;
	codeFolding?: boolean;
	/**
	 * Show CodeMirror's fold gutter with code folding. The canvas renderer
	 * draws its own fold markers, so it only needs the folding state.
	 */
	foldGutter?: boolean;
	/**
	 * The canvas renderer draws the selection, cursors, drop cursor, active
	 * line (and its gutter) and special characters itself, so those
	 * extensions are left out.
	 */
	canvas?: boolean;
	autoCloseBrackets?: boolean;
	bracketMatching?: boolean;
	highlightActiveLine?: boolean;
	highlightSelectionMatches?: boolean;
}

/**
 * Android draws its native selection handles for a DOM selection inside
 * the editor even after focus moves to a menu or page over it, so they
 * float above the ⋮ menu or Settings and can still be dragged there
 * (Acode issue #3059). Focus leaving the editor doesn't clear the DOM
 * selection, so this does. With `drawSelection()` the visible selection
 * is CodeMirror's own layer and stays; CodeMirror writes the DOM selection
 * again from its state when the editor gets focus back.
 */
const releaseNativeSelection = EditorView.domEventHandlers({
	blur(_event, view) {
		// Focus leaving the app (backgrounded) keeps it as it was.
		if (!document.hasFocus()) return false;
		const selection = document.getSelection();
		if (
			selection?.rangeCount &&
			view.contentDOM.contains(selection.anchorNode)
		) {
			selection.removeAllRanges();
		}
		return false;
	},
});

/**
 * Base extensions roughly matching the useful parts of CodeMirror's basicSetup
 */
export default function createBaseExtensions(
	options: BaseExtensionOptions = {},
): Extension[] {
	const {
		autoIndent = true,
		codeFolding = true,
		foldGutter: showFoldGutter = true,
		canvas = false,
		autoCloseBrackets = true,
		bracketMatching: enableBracketMatching = true,
		highlightActiveLine: enableHighlightActiveLine = true,
		highlightSelectionMatches: enableHighlightSelectionMatches = true,
	} = options;
	const extensions: Extension[] = [history()];
	if (!canvas) extensions.push(highlightSpecialChars());
	// Canvas views parse in a worker, and on the main thread if it fails.
	if (canvas) extensions.push(canvasSyntaxWorker);

	if (enableHighlightActiveLine && !canvas) {
		extensions.push(highlightActiveLineGutter());
	}
	if (codeFolding) {
		extensions.push(
			showFoldGutter ? foldGutter() : codeFoldingState(),
			indentationFolding,
		);
	}
	if (!canvas) {
		extensions.push(drawSelection(), dropCursor(), releaseNativeSelection);
	}
	extensions.push(EditorState.allowMultipleSelections.of(true));
	if (autoIndent) extensions.push(indentOnInput());
	extensions.push(
		syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
	);
	if (enableBracketMatching) extensions.push(bracketMatching());
	if (autoCloseBrackets) extensions.push(closeBrackets());
	extensions.push(rectangularSelection());
	extensions.push(crosshairCursor());
	if (enableHighlightActiveLine && !canvas) {
		extensions.push(highlightActiveLine());
	}
	if (enableHighlightSelectionMatches) {
		extensions.push(highlightSelectionMatches());
	}
	extensions.push(
		Prec.highest(
			keymap.of([
				{ key: "Tab", run: acceptCompletion },
				...completionKeymap.filter(({ run }) => run !== startCompletion),
			]),
		),
	);
	if (autoCloseBrackets) extensions.push(keymap.of(closeBracketsKeymap));
	// The user's own shortcuts come before opening the suggestions.
	extensions.push(
		Prec.low(
			keymap.of(completionKeymap.filter(({ run }) => run === startCompletion)),
		),
	);
	extensions.push(
		// This prevents tooltips from being going out of the editor area
		tooltips({
			tooltipSpace: (view) => {
				const rect = view.dom.getBoundingClientRect();
				const { paddingLeft, paddingRight } = getComputedStyle(view.dom);
				return {
					top: rect.top,
					left: rect.left + (Number.parseFloat(paddingLeft) || 0),
					bottom: window.innerHeight,
					right: window.innerWidth - (Number.parseFloat(paddingRight) || 0),
				};
			},
		}),
	);

	return extensions;
}
