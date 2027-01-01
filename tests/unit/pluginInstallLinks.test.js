import { expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

function setup({ installed = false } = {}) {
	const showPlugin = vi.fn();
	const fileSystem = vi.fn(() => ({ exists: async () => installed }));
	const { default: handleIntent } = loadSourceModule(
		"src/handlers/intent.js",
		{
			fileSystem,
			"dialogs/confirm": {},
			"lib/appLauncher/link": {},
			"lib/auth": {},
			"lib/fileTypeHandler": {},
			"lib/loadPlugins": {},
			"lib/openFile": {},
			"lib/removeAds": {},
			"utils/helpers": {},
			"pages/plugin": showPlugin,
			"./incomingFiles": {},
			"./webLink": async () => false,
		},
		{ PLUGIN_DIR: "file:///plugins" },
	);
	return {
		showPlugin,
		fileSystem,
		open: (id) =>
			handleIntent({
				action: "android.intent.action.VIEW",
				data: `acode://plugin/install/${id}`,
			}),
	};
}

it.each([
	"acode.python",
	"thunder.plugin.csv_to_table",
	"northlabs.bezier_studio.plugin",
	"code_formatter",
	"abcd",
	`a${"b".repeat(49)}`,
])("opens the page of plugin %s and starts its install", async (id) => {
	const f = setup();
	await f.open(id);
	expect(f.fileSystem).toHaveBeenCalledExactlyOnceWith("file:///plugins", id);
	expect(f.showPlugin).toHaveBeenCalledExactlyOnceWith({
		id,
		installed: false,
		install: true,
	});
});

it("tells the page when the plugin is already installed", async () => {
	const f = setup({ installed: true });
	await f.open("code_formatter");
	expect(f.showPlugin).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ id: "code_formatter", installed: true }),
	);
});

it.each([
	"",
	".",
	"..",
	"../../databases",
	"...hidden",
	"_private",
	"1plugin",
	"abc",
	`a${"b".repeat(50)}`,
	"Acode.Python",
	"some-author.plugin",
	"acode%2e%2e%2fplugin",
	"acode.python\n",
	"acode.python?x=1",
	"acode python",
	"acode\\python",
])("ignores an id that no plugin can have: %j", async (id) => {
	const f = setup();
	await f.open(id);
	expect(f.fileSystem).not.toHaveBeenCalled();
	expect(f.showPlugin).not.toHaveBeenCalled();
});
