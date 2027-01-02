import { isLocalScript } from "lib/appLauncher/appFile";
import isValidUserApp from "lib/appLauncher/isValidUserApp";
import readFileName from "lib/appLauncher/readFileName";
import { expect, it, vi } from "vitest";
import english from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

vi.mock("utils/helpers", () => ({ default: {} }));

const DOCUMENT = "content://media.documents/document";
const documents = { [`${DOCUMENT}/1`]: "a.js", [`${DOCUMENT}/2`]: "a.txt" };

vi.mock("fileSystem", () => ({
	default: (url) => ({
		async stat() {
			if (!documents[url]) throw new Error("Permission denied");
			return { name: documents[url] };
		},
	}),
}));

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
	action: { type: "file", value: "ftp://me:secret@example.com/a.md" },
};
const pluginApp = { id: "github", title: "GitHub", onclick() {} };

function setup(files = new Map()) {
	const restoreUserApps = vi.fn(async () => {});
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
					restoreUserApps,
				},
				isUserApp: (app) => "action" in app,
			},
			"lib/appLauncher/appFile": { __esModule: true, isLocalScript },
			"lib/appLauncher/isValidUserApp": asDefault(isValidUserApp),
			"lib/appLauncher/readFileName": asDefault(readFileName),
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
	return { files, alert, confirm, restoreUserApps, openPage, runItem };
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
	expect(phone.restoreUserApps).toHaveBeenCalledWith(userApp);
	const [[, question]] = phone.confirm.mock.calls;
	expect(question).toContain("Apps: 1");
	expect(question).not.toContain(strings["backup checksum mismatch"]);
});

it("shows the files of the scripts that a backup adds", async () => {
	const script = (id, value) => ({
		id,
		title: "<b>Docs</b>",
		action: { type: "script", value, label: "docs.js" },
	});
	const real = script("real", "file:///sdcard/a&b.js");
	const planted = script("planted", "file:///sdcard/notes.txt");
	const picked = script("picked", `${DOCUMENT}/1`);
	const plantedDocument = script("planted-document", `${DOCUMENT}/2`);
	const unreadable = script("unreadable", `${DOCUMENT}/3`);
	const launcherApps = [real, planted, picked, plantedDocument, unreadable];
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const backup = JSON.stringify({ version: 2, metadata: {}, launcherApps });
	const phone = setup(new Map([["backup", backup]]));
	await phone.openPage.restore("backup");
	expect(phone.restoreUserApps).toHaveBeenCalledWith(real, picked, unreadable);
	const [[, question]] = phone.confirm.mock.calls;
	expect(question).toContain("&lt;b>Docs&lt;/b>: <code>file:///sdcard/a&b.js");
	expect(question).toContain(`<code>a.js (${DOCUMENT}/1)</code>`);
	expect(question).toContain(`<code>${DOCUMENT}/3</code>`);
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
	const { restoreUserApps, alert, confirm, openPage } = setup(
		new Map([["backup", backup]]),
	);
	await openPage.restore("backup");
	expect(restoreUserApps).not.toHaveBeenCalled();
	expect(alert).not.toHaveBeenCalled();
	expect(confirm).toHaveBeenCalledTimes(2);
});

it("restores that the user had no apps", async () => {
	const backup = JSON.stringify({ version: 2, metadata: {}, launcherApps: [] });
	const phone = setup(new Map([["backup", backup]]));
	await phone.openPage.restore("backup");
	expect(phone.restoreUserApps).toHaveBeenCalledWith();
});
