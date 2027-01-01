import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import platform from "lib/platform";

/**
 * iOS hides its suggestion bar when both autocorrect and spellcheck are off,
 * which is the default of both editor renderers. Enabling only spellcheck
 * brings the bar back without letting autocorrect rewrite code. The value is
 * always explicit because the canvas renderer removes attributes it no longer
 * gets, and a missing spellcheck counts as enabled.
 */
export default function keyboardSuggestions(enabled: boolean): Extension {
	if (!platform.isIOS) return [];
	return EditorView.contentAttributes.of({ spellcheck: String(enabled) });
}
