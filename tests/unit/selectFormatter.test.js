import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import loadAcode from "../helpers/loadAcode";

it("formats the file once after a formatter is selected", async () => {
	const settings = Object.assign(new EventEmitter(), {
		value: { formatter: {} },
	});
	const showFormatterSettings = vi.fn();
	const { acode } = loadAcode(
		{
			"lib/settings": { __esModule: true, default: settings },
			"settings/formatterSettings": {
				__esModule: true,
				default: showFormatterSettings,
			},
		},
		{
			editorManager: {
				activeFile: { type: "editor", currentMode: "javascript" },
			},
		},
	);
	const format = vi.fn();
	acode.registerFormatter("prettier", ["js"], format);

	expect(await acode.format()).toBe(false);
	expect(showFormatterSettings).toHaveBeenCalledWith("javascript");
	expect(format).not.toHaveBeenCalled();

	settings.value.formatter.javascript = "prettier";
	settings.emit("update:formatter", settings.value.formatter);
	settings.emit("update:formatter", settings.value.formatter);

	expect(format).toHaveBeenCalledOnce();
});
