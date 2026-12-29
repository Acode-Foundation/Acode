// @vitest-environment happy-dom
import tag from "html-tag-js";
import { expect, it, vi } from "vitest";
import InstallPercent from "../../src/lib/installPercent.js";
import { joinUrl } from "../helpers/loadPluginInstaller";
import { loadSourceModule } from "../helpers/loadSourceModule";

const ID = "local.plugin";
const SOURCE = "https://remote.invalid/plugin.zip";
const STORE_PLUGIN = {
	id: ID,
	name: "From store",
	version: "3.0.0",
	description: "store",
};

it("shows a URL plugin's details once its first install ends", async () => {
	const { open, views, files, install, page } = setup();
	const { finish } = install(SOURCE);
	const opened = open();
	await vi.waitFor(() => expect(page.body).toBeTruthy());
	expect(page.body.querySelector("[data-progress]").dataset.progress).toBe(ID);
	expect(views).toEqual([]);

	addVersion(files, "1.0.0");
	finish();
	await opened;
	await vi.waitFor(() =>
		expect(views.at(-1)).toMatchObject({ installed: true, version: "1.0.0" }),
	);
	expect(page.settitle).toHaveBeenLastCalledWith("Local 1.0.0");
	expect(page.hide).not.toHaveBeenCalled();
});

it("shows an installed plugin that has no icon file", async () => {
	const { open, views, files, showError } = setup();
	addVersion(files, "1.0.0");
	files.get(`file:///plugins/${ID}/plugin.json`).icon = "icon.png";
	await open();
	expect(showError).not.toHaveBeenCalled();
	expect(views.at(-1)).toMatchObject({ installed: true, version: "1.0.0" });
	expect(views.at(-1).icon).toBeUndefined();
});

it("closes the page when a URL plugin's first install is cancelled", async () => {
	const { open, views, install, page, showError } = setup();
	const { install: pluginInstall } = install(SOURCE);
	const opened = open();
	await vi.waitFor(() => expect(page.body).toBeTruthy());
	pluginInstall.cancel();
	await opened;
	expect(page.hide).toHaveBeenCalledOnce();
	expect(views).toEqual([]);
	expect(showError).not.toHaveBeenCalled();
});

it("opens at once during a rebuild, then shows the new version", async () => {
	const { open, views, files, install } = setup();
	addVersion(files, "1.0.0");
	const { finish } = install(SOURCE);
	await open();
	expect(views.at(-1).version).toBe("1.0.0");

	addVersion(files, "2.0.0");
	finish();
	await vi.waitFor(() => expect(views.at(-1).version).toBe("2.0.0"));
	expect(views.at(-1).body).toBe("readme 2.0.0");
});

it("keeps the store's page when a plugin it knows is installed from a URL", async () => {
	const { open, views, files, install, page } = setup();
	addToStore(files);
	const { install: pluginInstall } = install(SOURCE);
	await open();
	expect(views.at(-1)).toMatchObject({ installed: false, version: "3.0.0" });

	pluginInstall.cancel();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(page.hide).not.toHaveBeenCalled();
	expect(views.at(-1)).toMatchObject({ installed: false, version: "3.0.0" });
});

it("recovers when it was opened before the download told which plugin it is", async () => {
	const { open, views, files, install } = setup();
	const { install: pluginInstall, finish } = install(SOURCE, SOURCE);
	await open();
	expect(views.at(-1)?.version).toBeUndefined();

	pluginInstall.identify({ id: ID, name: "Local" });
	addVersion(files, "1.0.0");
	finish();
	await vi.waitFor(() =>
		expect(views.at(-1)).toMatchObject({ installed: true, version: "1.0.0" }),
	);
});

it.each([
	["ends", (finish) => finish()],
	["is identified", () => {}],
])("recovers when the install %s before the store answers", async (_, act) => {
	const { open, views, files, install } = setup();
	const answer = Promise.withResolvers();
	files.set(`https://api.invalid/plugin/${ID}`, answer.promise);
	const { install: pluginInstall, finish } = install(SOURCE, SOURCE);
	const opened = open();
	await new Promise((resolve) => setTimeout(resolve, 10));

	pluginInstall.identify({ id: ID, name: "Local" });
	addVersion(files, "1.0.0");
	act(finish);
	await new Promise((resolve) => setTimeout(resolve, 10));
	answer.reject(new Error("Not found"));
	await new Promise((resolve) => setTimeout(resolve, 10));
	finish();
	await opened;
	expect(views.at(-1)).toMatchObject({ installed: true, version: "1.0.0" });
});

it("shows the URL build that replaced a store version", async () => {
	const { open, views, files, install } = setup();
	addToStore(files, { min_version_code: 9999 });
	addVersion(files, "2.0.0", null);
	const { finish } = install(SOURCE);
	await open();
	expect(views.at(-1)).toMatchObject({
		body: "store",
		currentVersion: "2.0.0",
		minVersionCode: 9999,
	});

	addVersion(files, "4.0.0");
	finish();
	await vi.waitFor(() =>
		expect(views.at(-1)).toMatchObject({
			version: "4.0.0",
			currentVersion: "",
			minVersionCode: -1,
			update: false,
		}),
	);
});

it("notices a URL build that replaced a store version before the store answered", async () => {
	const { open, views, files, install } = setup();
	const answer = Promise.withResolvers();
	files.set(`https://api.invalid/plugin/${ID}`, answer.promise);
	addVersion(files, "3.0.0", null);
	const { install: pluginInstall, finish } = install(SOURCE, SOURCE);
	const opened = open();
	await new Promise((resolve) => setTimeout(resolve, 10));

	pluginInstall.identify({ id: ID, name: "Local" });
	addVersion(files, "4.0.0");
	finish();
	await new Promise((resolve) => setTimeout(resolve, 10));
	answer.resolve(STORE_PLUGIN);
	await opened;
	expect(views.at(-1)).toMatchObject({ installed: true, version: "4.0.0" });
});

it("offers to uninstall a URL build that has no readme", async () => {
	const { open, views, files, install, alert } = setup();
	addToStore(files);
	const { finish } = install(SOURCE);
	await open();
	addVersion(files, "4.0.0");
	files.delete(`file:///plugins/${ID}/readme.md`);
	finish();
	await vi.waitFor(() =>
		expect(views.at(-1)).toMatchObject({
			installed: true,
			version: "4.0.0",
			body: "",
		}),
	);
	expect(alert).toHaveBeenCalledOnce();
});

it("keeps the store's details after an update from the store", async () => {
	const { open, views, files, install } = setup();
	addToStore(files);
	addVersion(files, "2.0.0", null);
	const { finish } = install(ID);
	await open();
	addVersion(files, "3.0.0", null);
	finish();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(views.at(-1)).toMatchObject({ body: "store", update: false });
});

it("ignores installs once it was closed while the store was asked", async () => {
	const { open, files, install, page } = setup();
	const answer = Promise.withResolvers();
	files.set(`https://api.invalid/plugin/${ID}`, answer.promise);
	const opened = open();
	await new Promise((resolve) => setTimeout(resolve, 10));
	page.hide();
	answer.resolve(STORE_PLUGIN);
	await opened;

	const { finish } = install(SOURCE);
	addVersion(files, "1.0.0");
	finish();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(page.settitle).not.toHaveBeenCalled();
});

it("loads a dependency from the store without waiting for the install", async () => {
	const { open, views, files, install } = setup();
	addToStore(files);
	install("parent", "parent").install.startDependency({
		id: ID,
		name: "Dependency",
	});
	await open();
	expect(views.at(-1)).toMatchObject({ installed: false, version: "3.0.0" });
});

function addToStore(files, details) {
	files.set(`https://api.invalid/plugin/${ID}`, {
		...STORE_PLUGIN,
		...details,
	});
}

function addVersion(files, version, source = SOURCE) {
	files.set(`file:///plugins/${ID}/plugin.json`, {
		name: `Local ${version}`,
		version,
		source,
		author: { name: "Test" },
	});
	files.set(`file:///plugins/${ID}/readme.md`, `readme ${version}`);
}

function setup() {
	const files = new Map();
	const views = [];
	const showError = vi.fn();
	const alert = vi.fn();
	const page = { settitle: vi.fn(), header: document.createElement("header") };
	page.hide = vi.fn(() => page.onhide());
	const strings = { plugin: "Plugin", installing: "Installing..." };
	const installs = loadSourceModule(
		"src/lib/pluginInstall.js",
		{ "./downloadProgress": () => "", "./installPercent": InstallPercent },
		{ strings, AbortController },
	);
	const markdown = {
		render(text) {
			if (typeof text !== "string") throw new Error("Not a string");
			return text;
		},
	};
	markdown.use = () => markdown;
	const fileSystem = (...parts) => {
		const url = joinUrl(...parts);
		return {
			exists: async () => files.has(url),
			readFile: async () => {
				if (!files.has(url)) throw new Error(`Missing ${url}`);
				return files.get(url);
			},
		};
	};
	const view = (props) => {
		views.push(props);
		return document.createElement("div");
	};
	const InstallProgress = ({ id }) => {
		const $progress = document.createElement("div");
		$progress.dataset.progress = id;
		return $progress;
	};

	const unused = [
		"./plugin.scss",
		"handlers/intent",
		"handlers/purchase",
		"lib/auth",
		"lib/customTab",
		"lib/installPlugin",
		"lib/showPurchaseError",
		"lib/startAd",
		"lib/uninstallPlugin",
		"markdown-it-anchor",
		"markdown-it-footnote",
		"markdown-it-github-alerts",
		"markdown-it-task-lists",
		"utils/mimeTypes",
	];
	const { default: open } = loadSourceModule(
		"src/pages/plugin/plugin.js",
		{
			...Object.fromEntries(unused.map((name) => [name, {}])),
			fileSystem,
			"components/installProgress": {
				__esModule: true,
				default: InstallProgress,
				trackInstalls: () => () => {},
			},
			"components/page": () => page,
			"dialogs/alert": alert,
			"dialogs/loader": { showTitleLoader() {}, removeTitleLoader() {} },
			"html-tag-js": tag,
			"lib/actionStack": { push() {}, remove() {} },
			"lib/config": { API_BASE: "https://api.invalid" },
			"lib/isPluginInstalled": async (id) =>
				files.has(`file:///plugins/${id}/plugin.json`),
			"lib/platform": {},
			"lib/pluginInstall": installs,
			"lib/purchaseWatch": { onPurchaseChange: () => () => {} },
			"lib/settings": { uiSettings: {} },
			"markdown-it": () => markdown,
			"utils/codeHighlight": { initHighlighting() {} },
			"utils/helpers": { showAd() {}, error: showError },
			"utils/Url": { join: joinUrl },
			"utils/version": { isVersionGreater: (a, b) => a > b },
			"./plugin.view.js": view,
		},
		{
			app: { append() {} },
			document,
			tag,
			strings,
			PLUGIN_DIR: "file:///plugins",
			window: { log() {} },
		},
	);

	return {
		files,
		views,
		page,
		showError,
		alert,
		open: () => open(ID),
		install(source, id = ID) {
			const install = new installs.default(source, "Local", id);
			let finish;
			install
				.start(
					() =>
						new Promise((resolve) => {
							finish = resolve;
						}),
				)
				.catch(() => {});
			return { install, finish };
		},
	};
}
