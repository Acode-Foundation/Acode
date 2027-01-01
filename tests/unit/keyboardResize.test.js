// @vitest-environment happy-dom
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	configuration: vi.fn(),
	banner: vi.fn(),
	platform: { isIOS: true },
	resize: new Map(),
	shortcuts: [],
}));
vi.mock("cm/commandRegistry", () => ({
	getCommandKeyBindings: () =>
		mocks.shortcuts.map((key) => ({
			name: key,
			shortcuts: [{ key, shadowedBy: null }],
		})),
}));
vi.mock("lib/platform", () => ({ default: mocks.platform }));
vi.mock("lib/startAd", () => ({ setBannerKeyboardVisible: mocks.banner }));
vi.mock("lib/systemConfiguration", () => ({
	getSystemConfiguration: mocks.configuration,
	HARDKEYBOARDHIDDEN_NO: 1,
}));
vi.mock("handlers/windowResize", () => ({
	default: { on: (name, listener) => mocks.resize.set(name, listener) },
}));
vi.mock("utils/keyboardEvent", () => ({
	default: (type, init) => new KeyboardEvent(type, init),
}));

let events;
beforeEach(async () => {
	vi.resetModules();
	vi.clearAllMocks();
	mocks.resize.clear();
	mocks.shortcuts = [];
	mocks.platform.isIOS = true;
	vi.stubGlobal("innerHeight", 1000);
	const listeners = vi.spyOn(document, "addEventListener");
	listeners.mockImplementation(() => {});
	const { default: keyboard } = await import("handlers/keyboard");
	listeners.mock.calls.find(([name]) => name === "deviceready")[1]();
	events = [];
	for (const name of [
		"keyboardShowStart",
		"keyboardShow",
		"keyboardHideStart",
		"keyboardHide",
	])
		keyboard.on(name, () => events.push(name));
});

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

it("reveals the iOS caret when software and hardware keyboards coexist", async () => {
	await resize(650, { hardKeyboardHidden: 1, keyboardHeight: 350 });
	expect(events).toEqual(["keyboardShowStart", "keyboardShow"]);
	expect(mocks.banner).toHaveBeenLastCalledWith(true);
});

it("uses native iOS visibility after rotation changes the available height", async () => {
	await resize(650, { hardKeyboardHidden: 2, keyboardHeight: 350 });
	const input = document.createElement("input");
	document.body.append(input);
	input.focus();
	events.length = 0;
	await resize(800, { hardKeyboardHidden: 2, keyboardHeight: 0 });
	expect(events).toEqual(["keyboardHideStart", "keyboardHide"]);
	expect(document.activeElement).not.toBe(input);
	expect(mocks.banner).toHaveBeenLastCalledWith(false);
});

it("ignores the compact iOS hardware-keyboard toolbar", async () => {
	await resize(950, { hardKeyboardHidden: 1, keyboardHeight: 50 });
	expect(events).toEqual([]);
	expect(mocks.banner).not.toHaveBeenCalled();
});

it("keeps Android hardware-keyboard resize behavior", async () => {
	mocks.platform.isIOS = false;
	await resize(650, { hardKeyboardHidden: 1, keyboardHeight: 350 });
	expect(events).toEqual([]);
	expect(mocks.banner).not.toHaveBeenCalled();
});

it("keeps Android software-keyboard show and hide events", async () => {
	mocks.platform.isIOS = false;
	await resize(650, { hardKeyboardHidden: 2, keyboardHeight: 350 });
	await resize(1000, { hardKeyboardHidden: 2, keyboardHeight: 0 });
	expect(events).toEqual([
		"keyboardShowStart",
		"keyboardShow",
		"keyboardHideStart",
		"keyboardHide",
	]);
});

it("sends the start events when the configuration arrives after the resize", async () => {
	mocks.platform.isIOS = false;
	await lateResize(650, { hardKeyboardHidden: 2, keyboardHeight: 350 });
	await lateResize(1000, { hardKeyboardHidden: 2, keyboardHeight: 0 });
	expect(events).toEqual([
		"keyboardShowStart",
		"keyboardShow",
		"keyboardHideStart",
		"keyboardHide",
	]);
});

it("keeps shortcuts typed in a tab page's input out of the hidden editor", async () => {
	const { default: keyboard } = await import("handlers/keyboard");
	const editor = document.createElement("div");
	const onEditorKey = vi.fn();
	editor.addEventListener("keydown", onEditorKey);
	const state = EditorState.create();
	vi.stubGlobal("editorManager", { editor: { contentDOM: editor, state } });
	const page = document.createElement("div");
	const input = document.createElement("input");
	const press = (target) =>
		keyboard({
			target: page,
			composedPath: () => [target],
			key: "x",
			ctrlKey: true,
		});

	press(input);
	expect(onEditorKey).not.toHaveBeenCalled();
	press(page);
	expect(onEditorKey).toHaveBeenCalledOnce();
});

it("forwards which key was pressed to the editor", async () => {
	const { default: keyboard } = await import("handlers/keyboard");
	const contentDOM = document.createElement("div");
	const onEditorKey = vi.fn();
	contentDOM.addEventListener("keydown", onEditorKey);
	vi.stubGlobal("editorManager", { editor: { contentDOM } });
	const target = document.createElement("button");
	keyboard({
		target,
		composedPath: () => [target],
		key: "(",
		keyCode: 57,
		altKey: true,
		shiftKey: true,
	});
	expect(onEditorKey.mock.calls[0][0].keyCode).toBe(57);
});

it("runs function keys pressed outside the editor", async () => {
	const { default: keyboard } = await import("handlers/keyboard");
	const toggleMenu = vi.fn(() => true);
	const formatCode = vi.fn(() => true);
	const state = EditorState.create({
		extensions: keymap.of([
			{ key: "F3", run: toggleMenu, scope: "editor app" },
			{ key: "F2", run: formatCode },
		]),
	});
	const contentDOM = document.createElement("div");
	const onEditorKey = vi.fn();
	contentDOM.addEventListener("keydown", onEditorKey);
	const activeFile = { type: "editor" };
	vi.stubGlobal("editorManager", { activeFile, editor: { contentDOM, state } });
	const button = document.createElement("button");
	const press = (key) =>
		keyboard({
			target: button,
			composedPath: () => [button],
			preventDefault() {},
			key,
		});

	press("F2");
	expect(onEditorKey.mock.calls[0][0].key).toBe("F2");

	// The hidden editor must not get it.
	activeFile.type = "page";
	press("F2");
	press("F3");
	expect(formatCode).not.toHaveBeenCalled();
	expect(toggleMenu).toHaveBeenCalledOnce();
	expect(onEditorKey).toHaveBeenCalledOnce();
});

it("runs app shortcuts typed in a tab page's input, and nothing else", async () => {
	const { default: keyboard } = await import("handlers/keyboard");
	const save = vi.fn(() => true);
	const cut = vi.fn(() => true);
	const state = EditorState.create({
		extensions: keymap.of([
			{ key: "Ctrl-s", run: save, scope: "editor app" },
			{ key: "Ctrl-x", run: cut },
		]),
	});
	const contentDOM = document.createElement("div");
	vi.stubGlobal("editorManager", { editor: { contentDOM, state } });
	const input = document.createElement("input");
	const page = document.createElement("div");
	const press = (key, target) => {
		const event = new KeyboardEvent("keydown", {
			key,
			ctrlKey: true,
			cancelable: true,
		});
		Object.defineProperties(event, {
			target: { value: target },
			composedPath: { value: () => [input, target] },
		});
		keyboard(event);
		return event.defaultPrevented;
	};

	expect(press("s", page)).toBe(true);
	expect(save).toHaveBeenCalledOnce();
	expect(press("x", page)).toBe(false);
	expect(cut).not.toHaveBeenCalled();
	// Dialogs and the sidebar are outside a shadow root.
	expect(press("s", input)).toBe(false);
	expect(save).toHaveBeenCalledOnce();
});

describe("shortcuts of two key presses", () => {
	const open = vi.fn(() => true);
	const type = vi.fn(() => true);
	let press;
	let page;
	let view;

	beforeEach(async () => {
		vi.useFakeTimers();
		mocks.platform.isIOS = false;
		mocks.shortcuts = ["Ctrl-K S", "Ctrl-B"];
		const { default: keyboard } = await import("handlers/keyboard");
		const scope = "editor app";
		view = new EditorView({
			state: EditorState.create({
				extensions: keymap.of([
					{ key: "Ctrl-k s", run: open, scope },
					{ key: "Ctrl-b", run: () => true, scope },
					{ key: "s", run: type },
					{ key: "Enter", run: type },
				]),
			}),
		});
		vi.stubGlobal("editorManager", {
			activeFile: { type: "page" },
			editor: view,
		});
		page = document.createElement("div");
		press = (from, key, init) => {
			const event = new KeyboardEvent("keydown", {
				key,
				cancelable: true,
				...init,
			});
			Object.defineProperties(event, {
				target: { value: page },
				composedPath: { value: () => [from, page] },
			});
			keyboard(event);
			return event.defaultPrevented;
		};
	});

	afterEach(() => {
		view.destroy();
		vi.useRealTimers();
	});

	it.each(["input", "button"])("finish with a plain key in a %s", (tag) => {
		const target = document.createElement(tag);
		press(target, "k", { ctrlKey: true });
		press(target, "Shift", { shiftKey: true });
		expect(press(target, "s")).toBe(true);
		expect(open).toHaveBeenCalledOnce();

		expect(press(target, "s")).toBe(false);
		expect(open).toHaveBeenCalledOnce();
		expect(type).not.toHaveBeenCalled();
	});

	it("leave Enter to a button after the first key is pressed twice", () => {
		const button = document.createElement("button");
		press(button, "k", { ctrlKey: true });
		press(button, "k", { ctrlKey: true });
		expect(press(button, "Enter")).toBe(false);
		expect(type).not.toHaveBeenCalled();
	});

	it.each(["input", "button"])("leave other keys to a %s", (tag) => {
		const target = document.createElement(tag);
		press(target, "b", { ctrlKey: true });
		expect(press(target, "s")).toBe(false);

		press(target, "k", { ctrlKey: true });
		vi.advanceTimersByTime(4001);
		expect(press(target, "s")).toBe(false);
		expect(open).not.toHaveBeenCalled();
		expect(type).not.toHaveBeenCalled();
	});
});

it("doesn't repeat a shortcut from a widget's shadow root in the editor", async () => {
	const { default: keyboard } = await import("handlers/keyboard");
	const contentDOM = document.createElement("div");
	const widget = document.createElement("div");
	contentDOM.append(widget);
	const onEditorKey = vi.fn();
	contentDOM.addEventListener("keydown", onEditorKey);
	vi.stubGlobal("editorManager", { editor: { contentDOM } });
	keyboard({
		target: widget,
		composedPath: () => [document.createElement("button"), widget, contentDOM],
		key: "s",
		ctrlKey: true,
	});
	expect(onEditorKey).not.toHaveBeenCalled();
});

async function lateResize(height, configuration) {
	vi.stubGlobal("innerHeight", height);
	const { promise, resolve } = Promise.withResolvers();
	mocks.configuration.mockReturnValue(promise);
	const handled = [
		mocks.resize.get("resizeStart")(),
		mocks.resize.get("resize")(),
	];
	resolve(configuration);
	await Promise.all(handled);
}

async function resize(height, configuration) {
	vi.stubGlobal("innerHeight", height);
	mocks.configuration.mockResolvedValue(configuration);
	await mocks.resize.get("resizeStart")();
	await mocks.resize.get("resize")();
}
