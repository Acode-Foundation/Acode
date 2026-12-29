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
	expect(storeRow("slow").dataset.installed).toBe("false");

	install("slow", "2.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["slow 2.0.0"]));
	expect(storeRow("slow").dataset.installed).toBe("true");
});

it("lists plugins that have no icon file", async () => {
	const { open, addFiles, install, installed } = setup({
		withoutIcon: ["a", "b"],
	});
	addFiles("a", "1.0.0");
	await open();
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0"]));
	install("b", "1.0.0");
	await vi.waitFor(() => expect(installed()).toEqual(["a 1.0.0", "b 1.0.0"]));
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
	await search.run("a");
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
	storeRow("far").querySelector(".switch").click();
	await vi.waitFor(() =>
		expect(storeRow("far").dataset.pluginEnabled).toBe("false"),
	);
	storeRow("far").querySelector(".switch").click();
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

it("lists the catalog once when no plugin is installed", async () => {
	const { open, store } = setup({ catalog: storePage("a", 2) });
	await open();
	await settle();
	expect(store()).toEqual(["a0", "a1"]);
});

it("drops a catalog page that was requested before the catalog was reloaded", async () => {
	const secondPage = Promise.withResolvers();
	const { openStore, page, store, scrollStore } = setup({
		respond: catalogPages({
			1: storePage("a", 50),
			2: secondPage.promise,
		}),
	});
	await openStore();
	scrollStore();
	await settle();
	page.querySelector("#owned_plugins").click();
	page.querySelector("#all_plugins").click();
	secondPage.resolve(storePage("b", 1));
	await settle();
	expect(store()).toEqual(storePage("a", 50).map(({ id }) => id));
});

it("doesn't load catalog pages into search results", async () => {
	const { openStore, openSearch, search, store, scrollStore } = setup({
		respond: catalogPages(
			{ 1: storePage("a", 50), 2: storePage("b", 1) },
			storePage("found", 1),
		),
	});
	await openStore();
	openSearch();
	await search.run("found");
	scrollStore();
	await settle();
	expect(store()).toEqual(["found0"]);

	search.hide();
	scrollStore();
	await vi.waitFor(() => expect(store()).toHaveLength(51));
});

it("adds a catalog page that arrived during a search when the search ends", async () => {
	const secondPage = Promise.withResolvers();
	const { openStore, openSearch, search, store, scrollStore } = setup({
		respond: catalogPages(
			{ 1: storePage("a", 50), 2: secondPage.promise },
			storePage("found", 1),
		),
	});
	await openStore();
	scrollStore();
	openSearch();
	await search.run("found");
	secondPage.resolve(storePage("b", 2));
	await settle();
	expect(store()).toEqual(["found0"]);

	search.hide();
	expect(store()).toHaveLength(52);
	expect(store().slice(-2)).toEqual(["b0", "b1"]);
});

it("searches the plugins that are installed now, not when the search began", async () => {
	const { open, addFiles, install, installed, openSearch, search, uninstall } =
		setup();
	addFiles("old-tool", "1.0.0");
	addFiles("other", "1.0.0");
	await open();
	await vi.waitFor(() => expect(installed()).toHaveLength(2));
	openSearch();
	await search.run("tool");
	expect(installed()).toEqual(["old-tool 1.0.0"]);
	uninstall("old-tool");
	expect(installed()).toEqual([]);
	install("new-tool", "1.0.0");
	await settle();
	await search.run("TOOL");
	expect(installed()).toEqual(["new-tool 1.0.0"]);
});

it("tracks the results of the latest remote search", async () => {
	const slow = Promise.withResolvers();
	const { open, install, page, openSearch, search, storeRow } = setup({
		respond(url) {
			if (url.includes("name=slow")) return slow.promise;
			return url.includes("name=") ? [{ id: "fast", version: "1.0.0" }] : [];
		},
	});
	await open();
	page.querySelector("#all_plugins").click();
	openSearch();
	await search.run("slow");
	await search.run("fast");
	slow.resolve([{ id: "slow", version: "1.0.0" }]);
	await settle();
	expect(storeRow("slow")).toBeNull();
	install("fast", "1.0.0");
	expect(storeRow("fast").dataset.installed).toBe("true");
});

it.each([
	["installed", "installedRow"],
	["owned", "ownedRow"],
])("turns a plugin off and on in the search results of the %s tab", async (section, row) => {
	const { open, addFiles, page, openSearch, search, ...rows } = setup({
		owned: [{ id: "a", version: "1.0.0" }],
	});
	addFiles("a", "1.0.0");
	await open();
	await vi.waitFor(() => expect(rows.ownedRow("a")).toBeTruthy());
	page.querySelector(`#${section}_plugins`).click();
	openSearch();
	await search.run("a");
	for (const enabled of ["false", "true", "false"]) {
		rows[row]("a").querySelector(".switch").click();
		await vi.waitFor(() =>
			expect(rows[row]("a").dataset.pluginEnabled).toBe(enabled),
		);
	}
	search.hide();
	expect(rows[row]("a").dataset.pluginEnabled).toBe("false");
});

it("updates the Owned tab after an install and an uninstall", async () => {
	const { open, install, ownedRow, uninstall } = setup({
		owned: [{ id: "a", version: "1.0.0" }],
	});
	await open();
	await vi.waitFor(() => expect(ownedRow("a")).toBeTruthy());
	expect(ownedRow("a").dataset.installed).toBe("false");
	install("a", "1.0.0");
	expect(ownedRow("a").dataset.installed).toBe("true");
	uninstall("a");
	expect(ownedRow("a").dataset.installed).toBe("false");
});

it("doesn't dim a disabled plugin after it was uninstalled", async () => {
	const { open, addFiles, page, ownedRow, storeRow, uninstall } = setup({
		catalog: [{ id: "a", version: "1.0.0" }],
		owned: [{ id: "a", version: "1.0.0" }],
		disabled: { a: true },
	});
	addFiles("a", "1.0.0");
	await open();
	page.querySelector("#all_plugins").click();
	await vi.waitFor(() => expect(storeRow("a")).toBeTruthy());
	expect(storeRow("a").dataset.pluginEnabled).toBe("false");
	uninstall("a");
	expect(storeRow("a").dataset.pluginEnabled).toBe("true");
	expect(ownedRow("a").dataset.pluginEnabled).toBe("true");
});

function storePage(prefix, count) {
	return Array.from({ length: count }, (_, index) => ({
		id: `${prefix}${index}`,
		version: "1.0.0",
	}));
}

function catalogPages(pages, found = []) {
	return (url) => {
		if (url.includes("owned")) return [];
		if (url.includes("name=")) return found;
		return pages[url.match(/page=(\d+)/)[1]];
	};
}

function settle() {
	return new Promise((resolve) => setTimeout(resolve, 20));
}

function setup({
	catalog = [],
	found = [],
	owned = [],
	disabled = {},
	withoutIcon = [],
	respond = (url) => {
		if (url.includes("owned")) return owned;
		return url.includes("name=") ? found : catalog;
	},
} = {}) {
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
			"components/searchbar": (
				$list,
				setHide,
				onhide,
				searchFunction,
				cloneResults,
			) =>
				searchBar(
					$list,
					setHide,
					onhide,
					// The modules run in separate contexts, each with its own Promise.
					searchFunction && (async (query) => searchFunction(query)),
					cloneResults,
				),
			"components/tabView": (props, children) =>
				tag("div", { ...props, children }),
			"components/tutorial": () => {},
			"dialogs/prompt": async () => null,
			"lib/actionStack": { push() {}, remove() {} },
			"lib/auth": { getLoggedInUser: async () => ({}) },
			"lib/config": { API_BASE: "https://api.invalid", SUPPORTED_EDITOR: "cm" },
			"lib/installPlugin": async () => {},
			"lib/isPluginInstalled": async (id) =>
				files.has(`file:///plugins/${id}/plugin.json`),
			"lib/loadPlugins": { enablePlugin: () => {} },
			"lib/pluginInstall": {
				onPluginInstalled(listener) {
					installedListeners.add(listener);
					return () => installedListeners.delete(listener);
				},
			},
			"lib/settings": { value: { pluginsDisabled: disabled }, update() {} },
			"pages/fileBrowser": async () => ({}),
			"pages/plugin": openedPage,
			"utils/helpers": {
				showAd() {},
				isIapAvailable: () => false,
				async toInternalUri(url) {
					if (withoutIcon.some((id) => url.includes(`/${id}/`))) {
						throw new Error(`Missing icon: ${url}`);
					}
					return url;
				},
			},
			"utils/Url": {
				join: joinUrl,
				basename: (url) => url.split("/").pop(),
			},
			"./item": ({ id, version, installed, enabled, onToggleEnabled }) =>
				tag("div", {
					className: "list-item",
					dataset: {
						id,
						installed: String(!!installed),
						pluginEnabled: String(enabled !== false),
					},
					children: [
						`${id} ${version}`,
						tag("span", {
							className: "switch",
							onclick: () => onToggleEnabled?.(id, enabled),
						}),
					],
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
				json: async () => respond(url),
			}),
			strings: new Proxy({}, { get: (_, key) => key }),
			PLUGIN_DIR: "file:///plugins",
		},
	);
	const [all, installedList, ownedList] = [0, 1, 2].map((i) => () => lists[i]);

	return {
		files,
		page,
		openedPage,
		search,
		addFiles,
		open,
		install(id, version) {
			addFiles(id, version);
			for (const listener of installedListeners) listener(id);
		},
		/** Opens the All tab with its first page loaded. */
		async openStore() {
			addFiles("installed", "1.0.0");
			await open();
			page.querySelector("#all_plugins").click();
			await settle();
		},
		openSearch: () =>
			page.onclick({ target: { dataset: { action: "search" } } }),
		uninstall(id) {
			page.onclick({ target: { dataset: { action: "open", id } } });
			const [, , onUninstall] = openedPage.mock.lastCall;
			onUninstall(id);
		},
		scrollStore: () => all().dispatchEvent(new Event("scroll")),
		store: () => [...all().children].map((el) => el.dataset.id),
		installed: () => [...installedList().children].map((el) => el.textContent),
		storeRow: (id) => all().querySelector(`[data-id="${id}"]`),
		installedRow: (id) => installedList().querySelector(`[data-id="${id}"]`),
		ownedRow: (id) => ownedList().querySelector(`[data-id="${id}"]`),
	};

	async function open(updates) {
		PluginsPage(updates);
		await new Promise((resolve) => setTimeout(resolve, 10));
	}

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
