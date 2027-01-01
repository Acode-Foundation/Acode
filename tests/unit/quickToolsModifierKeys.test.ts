import { findQuickToolCommand } from "cm/quickToolsModifierKeys";
import { expect, it } from "vitest";

it("doesn't take the end of a chord for a shortcut", () => {
	const commands = [
		{ name: "closeAllTabs", key: "Ctrl-K Ctrl-S" },
		{ name: "saveFile", key: "Ctrl-S" },
	];
	const save = findQuickToolCommand(commands, "s", { ctrlKey: true });
	expect(save?.name).toBe("saveFile");
});
