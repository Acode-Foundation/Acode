import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
import loadAcode from "../helpers/loadAcode";

let acode;
let closePage;
let editorManager;
let settings;
let showError;
let showFormatterSettings;

beforeEach(() => {
	const closeCallbacks = new Set();
	closePage = () => {
		for (const callback of closeCallbacks) callback();
		closeCallbacks.clear();
	};
	settings = Object.assign(new EventEmitter(), { value: { formatter: {} } });
	showError = vi.fn();
	showFormatterSettings = vi.fn(() => ({
		onClose: (callback) => closeCallbacks.add(callback),
	}));
	editorManager = {
		activeFile: { type: "editor", currentMode: "javascript" },
	};
	({ acode } = loadAcode(
		{
			"lib/settings": { __esModule: true, default: settings },
			"settings/formatterSettings": {
				__esModule: true,
				default: showFormatterSettings,
			},
			"utils/helpers": { __esModule: true, default: { error: showError } },
		},
		{ editorManager },
	));
});

it("formats the file once after a formatter is selected", async () => {
	const format = vi.fn();
	acode.registerFormatter("prettier", ["js"], format);

	expect(await acode.format()).toBe(false);
	expect(showFormatterSettings).toHaveBeenCalledWith("javascript");
	expect(format).not.toHaveBeenCalled();

	selectFormatter("prettier");
	selectFormatter("prettier");

	expect(format).toHaveBeenCalledOnce();
});

it("stops waiting for a formatter when the page is closed", async () => {
	const format = vi.fn();
	acode.registerFormatter("prettier", ["js"], format);

	await acode.format();
	closePage();
	selectFormatter("prettier");
	expect(format).not.toHaveBeenCalled();

	settings.value.formatter = {};
	await acode.format();
	selectFormatter("prettier");
	expect(format).toHaveBeenCalledOnce();
});

it("doesn't format a file that became active after the prompt opened", async () => {
	const format = vi.fn();
	acode.registerFormatter("prettier", ["js"], format);

	await acode.format();
	editorManager.activeFile = { type: "editor", currentMode: "css" };
	selectFormatter("prettier");

	expect(format).not.toHaveBeenCalled();
});

it.each([
	[
		"throws",
		() => {
			throw new Error("syntax");
		},
	],
	["rejects", async () => Promise.reject(new Error("syntax"))],
])("shows the error when the selected formatter %s", async (outcome, format) => {
	acode.registerFormatter("prettier", ["js"], format);

	await acode.format();
	expect(() => selectFormatter("prettier")).not.toThrow();

	await vi.waitFor(() => expect(showError).toHaveBeenCalledOnce());
	expect(showError.mock.calls[0][0].message).toBe("syntax");
});

function selectFormatter(id) {
	settings.value.formatter.javascript = id;
	settings.emit("update:formatter", settings.value.formatter);
}
