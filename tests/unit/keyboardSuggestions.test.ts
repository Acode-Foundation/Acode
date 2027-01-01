// @vitest-environment happy-dom
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test, vi } from "vitest";
import setInputType from "../../src/platforms/ios/input";

const platform = vi.hoisted(() => ({ isIOS: true }));
vi.mock("lib/platform", () => ({ default: platform }));

import keyboardSuggestions from "../../src/cm/keyboardSuggestions";

let view: EditorView;

afterEach(() => {
	setInputType("NORMAL");
	view.destroy();
	platform.isIOS = true;
});

test("normal mode enables iOS suggestions while autocorrect stays off", () => {
	createView(true);
	expect(view.contentDOM.getAttribute("spellcheck")).toBe("true");
	expect(view.contentDOM.getAttribute("autocorrect")).toBe("off");
});

test("switching keyboard modes updates an open editor", async () => {
	const compartment = createView(true);
	setInputType("NO_SUGGESTIONS");
	view.dispatch({
		effects: compartment.reconfigure(keyboardSuggestions(false)),
	});
	expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
	view.dispatch({
		effects: compartment.reconfigure(keyboardSuggestions(true)),
	});
	setInputType("NORMAL");
	await new Promise((resolve) => setTimeout(resolve));
	expect(view.contentDOM.getAttribute("spellcheck")).toBe("true");
});

test("Android keeps the editor's default attributes", () => {
	platform.isIOS = false;
	createView(true);
	expect(view.contentDOM.getAttribute("spellcheck")).toBe("false");
});

function createView(enabled: boolean): Compartment {
	const compartment = new Compartment();
	view = new EditorView({
		state: EditorState.create({
			extensions: compartment.of(keyboardSuggestions(enabled)),
		}),
		parent: document.body,
	});
	return compartment;
}
