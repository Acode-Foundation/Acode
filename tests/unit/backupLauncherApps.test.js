import isValidUserApp from "lib/appLauncher/isValidUserApp";
import { expect, it, vi } from "vitest";
import english from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

const strings = {
	...english,
	backup: { capitalize: () => "Backup" },
	restore: { capitalize: () => "Restore" },
};
const userApp = {
	id: "blog",
	title: "Blog",
	action: { type: "website", value: "example.com" },
};
const ftpApp = {
	id: "server",
	title: "Server",
	action: { type: "folder", value: "ftp://me:secret@example.com/" },
};
const pluginApp = { id: "github", title: "GitHub", onclick() {} };

function setup(files = new Map()) {
	const saveUserApps = vi.fn(async () => {});
	const alert = vi.fn();
	const confirm = vi.fn(
		async (title) => title !== strings["restore completed"],
	);
	const dialog = {
		show() {},
		hide() {},
		destroy() {},
		setMessage() {},
	};
	const asDefault = (value) => ({ __esModule: true, default: value });
	let runItem;
	const { default: openPage } = loadSourceModule(
		"src/settings/backupRestore.js",
		{
			fileSystem: asDefault((url) => ({
				exists: async () => files.has(url),
				lsDir: async () => [],
				readFile: async () => files.get(url),
				writeFile: async (content) => void files.set(url, content),
				createFile: async () => {},
				createDirectory: async () => {},
			})),
			"components/settingsPage": asDefault((title, items, callback) => {
				runItem = callback;
			}),
			"components/toast": asDefault(vi.fn()),
			"dialogs/alert": asDefault(alert),
			"dialogs/confirm": asDefault(confirm),
			"dialogs/loader": asDefault({ create: () => dialog }),
			"lib/appLauncher": {
				__esModule: true,
				default: {
					load: async () => {},
					apps: [pluginApp, userApp, ftpApp],
					saveUserApps,
				},
				isUserApp: (app) => "action" in app,
			},
			"lib/appLauncher/isValidUserApp": asDefault(isValidUserApp),
			"utils/codeHighlight": {
				escapeHtml: (text) => text.replaceAll("<", "&lt;"),
			},
			"lib/config": asDefault({}),
			"lib/platform": asDefault({}),
			"lib/settings": asDefault({ value: {}, update: async () => {} }),
			"pages/fileBrowser": asDefault(async () => ({ url: "sdcard" })),
			"utils/helpers": asDefault({}),
			"utils/Uri": asDefault({ getVirtualAddress: (url) => url }),
			"utils/Url": asDefault({ join: (...parts) => parts.join("/") }),
		},
		{
			strings,
			window: { PLUGIN_DIR: "plugins" },
			KEYBINDING_FILE: "keys",
			BuildInfo: {},
			location: { reload() {} },
		},
	);
	openPage();
	return { files, alert, confirm, saveUserApps, openPage, runItem };
}

it("moves the user's own apps to another phone", async () => {
	const { files, alert, runItem } = setup();
	runItem("backup");
	await vi.waitFor(() => expect(alert).toHaveBeenCalled());
	const [[url, content]] = files;
	expect(JSON.parse(content).launcherApps).toEqual([userApp]);
	expect(content).not.toContain("secret");

	const phone = setup(new Map([[url, content]]));
	await phone.openPage.restore(url);
	expect(phone.saveUserApps).toHaveBeenCalledWith(userApp);
	const [[, question]] = phone.confirm.mock.calls;
	expect(question).toContain("Apps: 1");
	expect(question).not.toContain(strings["backup checksum mismatch"]);
});

it.each([
	["no apps", undefined],
	["something else", "apps"],
	["damaged apps", [null, { id: "a" }, { ...userApp, action: {} }]],
	[
		"unsafe apps",
		[
			{ ...userApp, action: { type: "script", value: "run" } },
			{ ...userApp, action: { type: "website", value: "javascript:run()" } },
			{ ...userApp, icon: {} },
		],
	],
])("restores a backup with %s", async (description, launcherApps) => {
	const backup = JSON.stringify({ version: 2, metadata: {}, launcherApps });
	const { saveUserApps, alert, confirm, openPage } = setup(
		new Map([["backup", backup]]),
	);
	await openPage.restore("backup");
	expect(saveUserApps).not.toHaveBeenCalled();
	expect(alert).not.toHaveBeenCalled();
	expect(confirm).toHaveBeenCalledTimes(2);
});

it("shows the terminal commands of a backup before restoring them", async () => {
	const action = { type: "terminal", value: "cat < notes | sh" };
	const launcherApps = [{ id: "example-terminal", title: "Terminal", action }];
	const backup = JSON.stringify({ version: 2, metadata: {}, launcherApps });
	const { confirm, openPage } = setup(new Map([["backup", backup]]));
	await openPage.restore("backup");
	const [[, question]] = confirm.mock.calls;
	expect(question).toContain("Terminal: <code>cat &lt; notes | sh</code>");
});
