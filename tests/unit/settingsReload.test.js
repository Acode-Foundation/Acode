import { beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

vi.mock("components/toast", () => ({ default: vi.fn() }));
vi.mock("utils/helpers", () => ({
	default: { errorMessage: (error) => error.message },
}));
vi.mock("lib/reloadApp", () => ({ default: vi.fn() }));
vi.mock("lib/settingEffects", () => ({
	default: { appFont: vi.fn(), keyboardMode: vi.fn() },
}));
vi.mock("lib/settings", () => ({
	default: { reload: vi.fn(), get: () => "New", value: {} },
}));

import toast from "components/toast";
import confirmReloadApp from "lib/reloadApp";
import reloadSettings from "lib/reloadSettings";
import settingEffects from "lib/settingEffects";
import appSettings from "lib/settings";

const INVALID = "Invalid settings format";
let file;
let writeFile;

beforeEach(() => {
	file = "{}";
	writeFile = vi.fn(async (text) => {
		file = text;
	});
});

it("applies edits from the file without writing it back", async () => {
	const settings = await initSettings({ fontSize: "12px", tabSize: 2 });
	const { value } = settings;
	const onFontSize = vi.fn();
	const onTabSize = vi.fn();
	const onFontSizeSaved = vi.fn();
	const onTextWrap = vi.fn();
	settings.on("update:fontSize", onFontSize);
	settings.on("update:fontSize:after", onFontSizeSaved);
	settings.on("update:tabSize", onTabSize);
	settings.on("update:textWrap", onTextWrap);

	editFile({ fontSize: "16px", tabSize: 4 });
	const changes = await settings.reload();

	expect([...changes]).toEqual([
		["fontSize", "12px"],
		["tabSize", 2],
	]);
	expect(onFontSize.mock.calls).toEqual([["16px"]]);
	expect(onFontSizeSaved.mock.calls).toEqual([["16px"]]);
	expect(onTabSize.mock.calls).toEqual([[4]]);
	expect(onTextWrap).not.toHaveBeenCalled();
	expect(settings.value).toBe(value);
	expect(writeFile).not.toHaveBeenCalled();
	expect((await settings.reload()).size).toBe(0);
});

it("detects entries added to and removed from nested settings", async () => {
	const settings = await initSettings({ formatter: {} });

	editFile({ formatter: { javascript: "prettier" } });
	expect((await settings.reload()).has("formatter")).toBe(true);

	editFile({ formatter: {} });
	expect((await settings.reload()).has("formatter")).toBe(true);
	expect(settings.value.formatter).toEqual({});
});

it("uses defaults for removed or mistyped settings and keeps plugin values", async () => {
	const settings = await initSettings({ tabSize: 8, softTab: false });
	settings.value["some.plugin"] = { enabled: true };

	editFile({ softTab: "no", excludeFolders: null });
	await settings.reload();

	expect(settings.value.tabSize).toBe(2);
	expect(settings.value.softTab).toBe(true);
	expect(settings.value.excludeFolders).toContain("**/node_modules/**");
	expect(settings.value["some.plugin"]).toEqual({ enabled: true });
});

it("keeps the editor theme chosen while the app theme is System", async () => {
	const chosen = { appTheme: "system", editorTheme: "dracula" };
	const settings = await initSettings(chosen);

	editFile({ ...chosen, tabSize: 8 });
	expect([...(await settings.reload()).keys()]).toEqual(["tabSize"]);

	editFile({ ...chosen, editorTheme: "monokai" });
	await settings.reload();
	expect(settings.value.editorTheme).toBe("monokai");
});

it.each([
	"{ broken",
	"[]",
	"null",
])("keeps the current settings when the file holds %s", async (text) => {
	const settings = await initSettings({ tabSize: 8 });
	file = text;

	await expect(settings.reload()).rejects.toThrow(INVALID);

	expect(settings.value.tabSize).toBe(8);
	expect(writeFile).not.toHaveBeenCalled();
});

it("reports each setting's own value when several change in one update", async () => {
	const settings = await initSettings({ fontSize: "12px", tabSize: 2 });
	const onFontSize = vi.fn();
	settings.on("update:fontSize", onFontSize);

	await settings.update({ fontSize: "16px", tabSize: 4 }, false);

	expect(onFontSize.mock.calls).toEqual([["16px"]]);
});

it("applies side effects for changed settings and offers a reload only when needed", async () => {
	vi.stubGlobal("strings", { "settings applied": "Settings applied" });
	appSettings.reload.mockResolvedValueOnce(new Map([["appFont", "Old"]]));

	await reloadSettings();
	expect(settingEffects.appFont).toHaveBeenCalledExactlyOnceWith("New", "Old");
	expect(settingEffects.keyboardMode).not.toHaveBeenCalled();
	expect(confirmReloadApp).not.toHaveBeenCalled();
	expect(toast).toHaveBeenLastCalledWith("Settings applied");

	appSettings.reload.mockResolvedValueOnce(
		new Map([["editorRenderer", "dom"]]),
	);
	await reloadSettings();
	expect(confirmReloadApp).toHaveBeenCalledOnce();

	vi.spyOn(console, "error").mockImplementationOnce(() => {});
	appSettings.reload.mockRejectedValueOnce(new Error(INVALID));
	await reloadSettings();
	expect(toast).toHaveBeenLastCalledWith(INVALID);
});

it("keeps other listeners when one that isn't registered is removed", async () => {
	const settings = await initSettings({ tabSize: 2 });
	const onTabSize = vi.fn();
	const removed = vi.fn();
	settings.on("update:tabSize", removed);
	settings.on("update:tabSize", onTabSize);

	settings.off("update:tabSize", removed);
	settings.off("update:tabSize", removed);
	settings.off("update:fontSize", removed);
	await settings.update({ tabSize: 4, fontSize: "16px" }, false);

	expect(removed).not.toHaveBeenCalled();
	expect(onTabSize.mock.calls).toEqual([[4]]);
});

function editFile(settings) {
	file = JSON.stringify({ appTheme: "dark", ...settings });
}

async function initSettings(initial) {
	editFile(initial);
	class ThemeBuilder {
		static fromJSON = () => new ThemeBuilder();
		toJSON = () => ({});
	}
	const { default: settings } = loadSourceModule(
		"src/lib/settings.js",
		{
			fileSystem: () => ({
				exists: async () => true,
				readFile: async () => file,
				writeFile,
			}),
			"theme/builder": ThemeBuilder,
			"theme/list": { update: vi.fn() },
			"theme/preInstalled": { getSystemEditorTheme: () => "one_dark" },
			"utils/helpers": { parseJSON: JSON.parse },
			"utils/Url": { join: (...parts) => parts.join("/") },
			"./config": {},
			"./lang": {},
			"./systemConfiguration": { isDeviceDarkTheme: () => true },
		},
		{
			DATA_STORAGE: "file:///data",
			devicePixelRatio: 1,
			strings: { "backup invalid settings": INVALID },
			// Shared with the test realm so constructor checks match.
			Object,
			JSON,
			structuredClone,
		},
	);
	await settings.init();
	return settings;
}
