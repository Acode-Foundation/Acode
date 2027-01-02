// @vitest-environment happy-dom
import tag from "html-tag-js";
import { beforeEach, expect, it, vi } from "vitest";
import strings from "../../src/lang/en-us.json";
import { loadSourceModule } from "../helpers/loadSourceModule";

const asDefault = (value) => ({ __esModule: true, default: value });
const userApp = {
	id: "blog",
	title: "Blog",
	action: { type: "website", value: "example.com" },
};
const pluginApp = {
	id: "issues",
	title: "Issues",
	pluginId: "acode.github",
	onclick() {},
};

let choose;
let apps;
let select;
let uninstall;
let deleteUserApp;
let deleteWebAppData;
let widget;
let $container;

beforeEach(() => {
	apps = [pluginApp, userApp, { id: "unknown", title: "Old", onclick() {} }];
	choose = undefined;
	select = vi.fn(async () => choose);
	uninstall = vi.fn();
	deleteUserApp = vi.fn();
	deleteWebAppData = vi.fn();
	widget = {
		add: vi.fn(),
		isInWidget: vi.fn(async () => false),
		removeFromWidget: vi.fn(),
	};
	setup();
});

it("offers to uninstall the plugin of an app instead of deleting it", async () => {
	expect(await openMenu("issues")).toEqual(["shortcut", "uninstall"]);
	expect(await openMenu("blog")).toEqual(["edit", "shortcut", "delete"]);
	expect(await openMenu("unknown")).toEqual(["shortcut"]);
});

it("uninstalls the plugin by its own name", async () => {
	choose = "uninstall";
	await openMenu("issues");
	await vi.waitFor(() =>
		expect(uninstall).toHaveBeenCalledWith("acode.github", "GitHub"),
	);
	expect(deleteUserApp).not.toHaveBeenCalled();
});

it("deletes the user's own app", async () => {
	choose = "delete";
	await openMenu("blog");
	await vi.waitFor(() => expect(deleteUserApp).toHaveBeenCalledWith("blog"));
	expect(uninstall).not.toHaveBeenCalled();
	expect(deleteWebAppData).not.toHaveBeenCalled();
});

it("deletes what an app's page saved, even if it now opens a website", async () => {
	const action = { type: "website", value: "example.com", port: 20001 };
	apps = [{ id: "page", title: "Page", action }];
	setup();
	choose = "delete";
	await openMenu("page");
	await vi.waitFor(() => expect(deleteWebAppData).toHaveBeenCalledWith("page"));
});

it.each([
	[20001, 1],
	[undefined, 0],
])("deletes what an app with port %s saved, whatever it opens now", async (port, times) => {
	choose = "delete";
	apps = [{ ...userApp, action: { ...userApp.action, port } }];
	setup();
	await openMenu("blog");
	await vi.waitFor(() => expect(deleteUserApp).toHaveBeenCalledWith("blog"));
	await new Promise((resolve) => setTimeout(resolve));
	expect(deleteWebAppData).toHaveBeenCalledTimes(times);
});

it("adds an app to the widget on iOS, or takes it out again", async () => {
	setup({ isIOS: true });
	choose = "add-to-widget";
	expect(await openMenu("blog")).toEqual([
		"edit",
		"add-to-widget",
		"shortcut",
		"delete",
	]);
	await vi.waitFor(() => expect(widget.add).toHaveBeenCalledWith(userApp));

	widget.isInWidget.mockResolvedValue(true);
	choose = "remove-from-widget";
	expect(await openMenu("issues")).toEqual([
		"remove-from-widget",
		"shortcut",
		"uninstall",
	]);
	await vi.waitFor(() =>
		expect(widget.removeFromWidget).toHaveBeenCalledWith("issues"),
	);
});

it("opens the menu even if the widget's apps can't be read", async () => {
	setup({ isIOS: true });
	vi.spyOn(console, "error").mockImplementation(() => {});
	widget.isInWidget.mockRejectedValue("no app group");
	expect(await openMenu("blog")).toContain("delete");
});

it("says so while it is empty", () => {
	expect($container.classList.contains("empty")).toBe(false);
	apps = [];
	setup();
	expect($container.classList.contains("empty")).toBe(true);
});

async function openMenu(id) {
	select.mockClear();
	$container
		.querySelector(`[data-id="${id}"]`)
		.dispatchEvent(new Event("contextmenu", { cancelable: true }));
	await vi.waitFor(() => expect(select).toHaveBeenCalled());
	return select.mock.calls[0][1].map(([action]) => action);
}

function setup(platform = {}) {
	const module = loadSourceModule(
		"src/sidebarApps/appLauncher/index.tsx",
		{
			"./style.scss": {},
			fileSystem: asDefault((url) => ({
				readFile: async () => ({
					name: url === "plugins/acode.github/plugin.json" ? "GitHub" : "",
				}),
			})),
			"components/launcherIcon": asDefault(() => tag("span")),
			"components/sidebar": asDefault({ hide() {} }),
			"dialogs/confirm": asDefault(async () => true),
			"dialogs/select": asDefault(select),
			"lib/appLauncher": {
				...asDefault({
					apps,
					load: async () => {},
					onChange() {},
					deleteUserApp,
				}),
				isUserApp: (app) => "action" in app,
			},
			"lib/appLauncher/shortcut": {
				...asDefault(vi.fn()),
				removeShortcut: vi.fn(),
			},
			"lib/appLauncher/webApp": { deleteWebAppData },
			"lib/appLauncher/widget": { ...asDefault(widget.add), ...widget },
			"lib/platform": asDefault(platform),
			"utils/helpers": asDefault({ error: vi.fn() }),
			"utils/Url": asDefault({ join: (...parts) => parts.join("/") }),
			"../extensions": { uninstall },
		},
		{ tag, document, strings, PLUGIN_DIR: "plugins" },
	);
	$container = tag("div");
	const [, , , initApp] = module.default;
	initApp($container);
}
