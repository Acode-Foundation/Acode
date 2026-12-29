// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { expect, it, vi } from "vitest";
import { joinUrl } from "../helpers/loadPluginInstaller";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

it("lists a plugin that was installed elsewhere and isn't in the loaded catalog", async () => {
	const { open, install, installed } = setup();
	await open();
	install("elsewhere", "1.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["elsewhere 1.0.0"]));
});

it("lists a plugin whose files were being written when the page opened", async () => {
	const { open, files, install, installed, storeRow } = setup({
		catalog: [{ id: "slow", version: "2.0.0" }],
	});
	files.set("file:///plugins/slow", null);
	await open();
	await vi.waitFor(() => expect(storeRow("slow")).toBeTruthy());
	expect(installed()).toEqual([]);

	install("slow", "2.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["slow 2.0.0"]));
	expect(storeRow("slow").dataset.installed).toBe("true");
});

it("shows the new version of an updated plugin once", async () => {
	const { open, addFiles, install, installed } = setup();
	addFiles("a", "1.0.0");
	addFiles("b", "1.0.0");
	await open();
	await vi.waitFor(() => expect(installed()).toHaveLength(2));
	install("a", "2.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["a 2.0.0", "b 1.0.0"]));
});

it("leaves search results alone and lists the plugin when the search ends", async () => {
	const { open, addFiles, install, installed, page, search } = setup();
	addFiles("a", "1.0.0");
	await open();
	await vi.waitFor(() => expect(installed()).toHaveLength(1));

	page.onclick({ target: { dataset: { action: "search" } } });
	install("b", "1.0.0");
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(installed()).toEqual(["a 1.0.0"]);
	search.hide();
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0", "b 1.0.0"]));
});

it("lists a plugin that was installed during a search on the Owned tab", async () => {
	const { open, addFiles, install, installed, page, search } = setup();
	addFiles("a", "1.0.0");
	await open();
	await vi.waitFor(() => expect(installed()).toHaveLength(1));
	page.querySelector("#owned_plugins").click();
	page.onclick({ target: { dataset: { action: "search" } } });
	install("b", "1.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0", "b 1.0.0"]));
	search.hide();
	expect(installed()).toEqual(["a 1.0.0", "b 1.0.0"]);
});

it("drops the progress of an install that ended during a search", async () => {
	const { open, page, search, storeRow } = setup({
		catalog: [{ id: "a", version: "1.0.0" }],
	});
	await open();
	page.querySelector("#all_plugins").click();
	await vi.waitFor(() => expect(storeRow("a")).toBeTruthy());
	storeRow("a").append(tag("div", { className: "install-ring" }));
	page.onclick({ target: { dataset: { action: "search" } } });
	search.hide();
	expect(storeRow("a").querySelector(".install-ring")).toBeNull();
});

it("marks a plugin found by a remote search as installed", async () => {
	const { open, install, page, search, storeRow } = setup({
		found: [{ id: "far", version: "1.0.0" }],
	});
	await open();
	page.onclick({ target: { dataset: { action: "search" } } });
	await search.run("far");
	expect(storeRow("far").dataset.installed).toBe("false");
	install("far", "1.0.0");
	expect(storeRow("far").dataset.installed).toBe("true");
});

it.each([
	["is cleared", (search) => search.run("")],
	["closes", (search) => search.hide()],
])("shows what changed in the catalog when the search %s", async (_, restore) => {
	const { open, addFiles, install, page, search, storeRow, openedPage } = setup(
		{
			catalog: ["new", "old", "same"].map((id) => ({ id, version: "1.0.0" })),
			found: [{ id: "new", version: "1.0.0" }],
		},
	);
	addFiles("old", "1.0.0");
	await open();
	await vi.waitFor(() => expect(storeRow("old")).toBeTruthy());
	page.querySelector("#all_plugins").click();
	await vi.waitFor(() => expect(storeRow("same")).toBeTruthy());
	const $same = storeRow("same");
	page.onclick({ target: { dataset: { action: "open", id: "old" } } });
	const [, , onUninstall] = openedPage.mock.calls[0];

	page.onclick({ target: { dataset: { action: "search" } } });
	await search.run("new");
	install("new", "1.0.0");
	onUninstall("old");
	await restore(search);
	expect(storeRow("new").dataset.installed).toBe("true");
	expect(storeRow("old").dataset.installed).toBe("false");
	expect(storeRow("same")).toBe($same);
});

it("turns a plugin found by a remote search off and on again", async () => {
	const { open, install, page, search, storeRow } = setup({
		found: [{ id: "far", version: "1.0.0" }],
	});
	await open();
	page.querySelector("#all_plugins").click();
	page.onclick({ target: { dataset: { action: "search" } } });
	await search.run("far");
	install("far", "1.0.0");
	storeRow("far").click();
	await vi.waitFor(() =>
		expect(storeRow("far").dataset.pluginEnabled).toBe("false"),
	);
	storeRow("far").click();
	await vi.waitFor(() =>
		expect(storeRow("far").dataset.pluginEnabled).toBe("true"),
	);
});

it("still lists installs after a remote search that failed", async () => {
	const { open, install, installed, page, search } = setup({
		found: { error: "Not found" },
	});
	await open();
	page.onclick({ target: { dataset: { action: "search" } } });
	await search.run("far");
	search.hide();
	install("a", "1.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0"]));
});

it("doesn't bring an uninstalled plugin back after a search on the updates page", async () => {
	const { open, addFiles, installed, page, search, openedPage } = setup();
	addFiles("a", "1.0.0");
	addFiles("b", "1.0.0");
	await open(["a", "b"]);
	await vi.waitFor(() => expect(installed()).toHaveLength(2));
	page.onclick({ target: { dataset: { action: "open", id: "a" } } });
	const [, , onUninstall] = openedPage.mock.calls[0];
	onUninstall("a");
	page.onclick({ target: { dataset: { action: "search" } } });
	search.hide();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(installed()).toEqual(["b 1.0.0"]);
});

it("only lists the updates on the page that shows them", async () => {
	const { open, addFiles, install, installed } = setup();
	addFiles("a", "1.0.0");
	await open(["a"]);
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0"]));
	install("b", "1.0.0");
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(installed()).toEqual(["a 1.0.0"]);
});

function setup({ catalog = [], found = [] } = {}) {
	const openedPage = vi.fn();
	const files = new Map([["file:///plugins", null]]);
	const installedListeners = new Set();
	const lists = [];
	const search = {
		async run(query) {
			const $input = document.querySelector("#search-bar input");
			$input.value = query;
			$input.oninput();
			await new Promise((resolve) => setTimeout(resolve, 10));
		},
		hide: () => document.querySelector("#search-bar .clearclose").click(),
	};
	const page = Object.assign(document.createElement("div"), {
		settitle: vi.fn(),
		header: document.createElement("header"),
	});
	Object.defineProperty(page, "body", {
		set: (body) => page.replaceChildren(body),
	});
	document.body.replaceChildren();
	const { default: searchBar } = loadSourceModule(
		"src/components/searchbar/index.js",
		{
			"./style.scss": {},
			"components/checkbox": { updateSwitchHandle() {} },
			"html-tag-js/ref": Ref,
			"lib/actionStack": { push() {}, remove() {} },
		},
		{
			tag,
			app: document.body,
			document,
			window: { log() {} },
			strings: {},
			Event,
			clearTimeout,
			setTimeout: (callback) => setTimeout(callback, 0),
		},
	);

	const { default: PluginsPage } = loadSourceModule(
		"src/pages/plugins/plugins.js",
		{
			"./plugins.scss": {},
			fileSystem: readFixture,
			"components/contextmenu": () => {},
			"components/installProgress": {
				trackInstalls: (...$lists) => {
					lists.push(...$lists);
					return () => {};
				},
			},
			"components/page": () => page,
			"components/searchbar": ($list, setHide, onhide, searchFunction) =>
				searchBar(
					$list,
					setHide,
					onhide,
					// The modules run in separate contexts, each with its own Promise.
					searchFunction && (async (query) => searchFunction(query)),
				),
			"components/tabView": (props, children) =>
				tag("div", { ...props, children }),
			"components/tutorial": () => {},
			"dialogs/prompt": async () => null,
			"lib/actionStack": { push() {}, remove() {} },
			"lib/auth": { getLoggedInUser: async () => null },
			"lib/config": { API_BASE: "https://api.invalid", SUPPORTED_EDITOR: "cm" },
			"lib/installPlugin": async () => {},
			"lib/loadPlugins": { enablePlugin: () => {} },
			"lib/pluginInstall": {
				onPluginInstalled(listener) {
					installedListeners.add(listener);
					return () => installedListeners.delete(listener);
				},
			},
			"lib/settings": { value: {}, update() {} },
			"pages/fileBrowser": async () => ({}),
			"pages/plugin": openedPage,
			"utils/helpers": {
				showAd() {},
				isIapAvailable: () => false,
				toInternalUri: async (url) => url,
			},
			"utils/Url": {
				join: joinUrl,
				basename: (url) => url.split("/").pop(),
			},
			"./item": ({ id, version, installed, enabled, onToggleEnabled }) =>
				tag("div", {
					className: "list-item",
					textContent: `${id} ${version}`,
					dataset: {
						id,
						installed: String(!!installed),
						pluginEnabled: String(enabled !== false),
					},
					onclick: () => onToggleEnabled?.(id, enabled),
				}),
		},
		{
			tag,
			app: document.body,
			document,
			window: { log() {}, toast() {}, acode: { unmountPlugin() {} } },
			navigator: { onLine: true },
			fetch: async (url) => ({
				ok: true,
				json: async () => {
					if (url.includes("owned")) return [];
					return url.includes("name=") ? found : catalog;
				},
			}),
			strings: new Proxy({}, { get: (_, key) => key }),
			PLUGIN_DIR: "file:///plugins",
		},
	);
	const [all, installedList] = [() => lists[0], () => lists[1]];

	return {
		files,
		page,
		openedPage,
		search,
		addFiles,
		async open(updates) {
			PluginsPage(updates);
			await new Promise((resolve) => setTimeout(resolve, 10));
		},
		install(id, version) {
			addFiles(id, version);
			for (const listener of installedListeners) listener(id);
		},
		installed: () => [...installedList().children].map((el) => el.textContent),
		storeRow: (id) => all().querySelector(`[data-id="${id}"]`),
	};

	function addFiles(id, version) {
		files.set(`file:///plugins/${id}`, null);
		files.set(
			`file:///plugins/${id}/plugin.json`,
			JSON.stringify({ id, version, icon: "icon.png" }),
		);
	}

	function readFixture(...parts) {
		const url = joinUrl(...parts);
		return {
			async readFile() {
				if (!files.has(url)) throw new Error(`Missing fixture: ${url}`);
				return JSON.parse(files.get(url));
			},
			lsDir: async () =>
				[...files.keys()]
					.filter((path) => /^file:\/\/\/plugins\/[^/]+$/.test(path))
					.map((path) => ({ url: path })),
		};
	}
}
