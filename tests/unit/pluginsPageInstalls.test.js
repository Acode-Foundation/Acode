// @vitest-environment happy-dom
import { createRequire } from "node:module";
import tag from "html-tag-js";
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
	const search = {};
	const page = Object.assign(document.createElement("div"), {
		settitle: vi.fn(),
		header: document.createElement("header"),
	});
	Object.defineProperty(page, "body", {
		set: (body) => page.replaceChildren(body),
	});
	document.body.replaceChildren();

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
			"components/searchbar": searchBar,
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
			"lib/settings": { value: {} },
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
			"./item": ({ id, version, installed }) =>
				tag("div", {
					textContent: `${id} ${version}`,
					dataset: { id, installed: String(!!installed) },
				}),
		},
		{
			tag,
			app: document.body,
			document,
			window: { log() {} },
			navigator: { onLine: true },
			queueMicrotask,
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

	/** Like the real one, it puts back the rows it found when it closes. */
	function searchBar($list, setHide, onhide, searchFunction) {
		const rows = [...$list.children];
		search.run = async (query) => {
			$list.replaceChildren(...(await searchFunction(query)));
		};
		search.hide = () => {
			onhide?.();
			$list.replaceChildren(...rows);
		};
		setHide(search.hide);
	}
}
