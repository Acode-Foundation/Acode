// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import tag from "html-tag-js";
import actionStack from "lib/actionStack";
import mustache from "mustache";
import closePages from "utils/closePages";
import { beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("lib/platform", () => ({ default: {} }));
vi.mock("lib/settings", () => ({ default: { value: {} } }));

createRequire(path.resolve("package.json"))("html-tag-js/polyfill");

const PARENT = "file:///parent";
const CHILD = "file:///parent/child";
const FOLDERS = {
	[PARENT]: ["b.txt", ".hidden", "a.txt", "child/"],
	[CHILD]: ["d.txt", "c.txt"],
};

beforeEach(() => {
	actionStack.setMark();
	actionStack.clearFromMark();
	document.body.replaceChildren();
	localStorage.clear();
});

it("applies changed settings to the open folder and to folders visited before", async () => {
	const browser = await openChildFolder();
	expect(listedNames()).toEqual(["c.txt", "d.txt"]);

	browser.closeSettingsWith({ sortByName: false, showHiddenFiles: true });
	await vi.waitFor(() => expect(listedNames()).toEqual(["d.txt", "c.txt"]));

	browser.goToParent();
	await vi.waitFor(() =>
		expect(listedNames()).toEqual(["child", "b.txt", ".hidden", "a.txt"]),
	);
});

it("keeps the cached folders when no listing setting changed", async () => {
	const browser = await openChildFolder();
	browser.lsDir.mockClear();

	browser.closeSettingsWith({ listFiles: false });
	browser.goToParent();

	await vi.waitFor(() =>
		expect(listedNames()).toEqual(["child", "a.txt", "b.txt"]),
	);
	expect(browser.lsDir).not.toHaveBeenCalled();
});

it("remembers the open folder when a shared file closes the browser", async () => {
	const browser = await openChildFolder();
	const { fileBrowserState } = localStorage;
	browser.lsDir.mockClear();
	expect(await closePages()).toBe(true);
	await expect(browser.selection).rejects.toThrow("User cancelled");
	expect(localStorage.fileBrowserState).toBe(fileBrowserState);
	expect(JSON.parse(fileBrowserState).at(-1).url).toBe(CHILD);
	expect(browser.lsDir).not.toHaveBeenCalled();
});

async function openChildFolder() {
	const settings = {
		value: {
			fileBrowser: {
				sortByName: true,
				showHiddenFiles: false,
				listFiles: true,
			},
		},
	};
	const menus = [];
	const lsDir = vi.fn(async (url) => FOLDERS[url].map(createEntry(url)));
	let closeSettings;
	const dependencies = {
		fileSystem: (url) => ({ lsDir: () => lsDir(url) }),
		mustache,
		"components/checkbox": () => document.createElement("input"),
		"components/contextmenu": () => {
			const menu = { hide: vi.fn() };
			menus.push(menu);
			return menu;
		},
		"components/page": createPage,
		"dialogs/loader": { create: vi.fn(), destroy: vi.fn() },
		"lib/actionStack": actionStack,
		"lib/settings": settings,
		"settings/filesSettings": () => ({
			onClose: (callback) => {
				closeSettings = callback;
			},
			show: vi.fn(),
		}),
		"utils/helpers": {
			parseJSON: (value) => (value ? JSON.parse(value) : null),
			parseHTML: (html) =>
				new DOMParser().parseFromString(html, "text/html").body
					.firstElementChild,
			showAd: vi.fn(),
			uuid: () => "id",
			sortDir,
		},
		"utils/motion": { animateEntrance() {} },
		"utils/Url": { getProtocol: () => "file:" },
		"./fileBrowser.hbs": readTemplate("fileBrowser"),
		"./list.hbs": readTemplate("list"),
	};
	localStorage.fileBrowserState = JSON.stringify([
		{ url: PARENT, name: "parent" },
	]);
	const { default: FileBrowser } = loadSourceModule(
		"src/pages/fileBrowser/fileBrowser.js",
		new Proxy(dependencies, {
			has: () => true,
			get: (modules, id) => modules[id] ?? {},
		}),
		{
			app: document.body,
			document,
			localStorage,
			strings: new Proxy({}, { get: (_, key) => String(key) }),
			tag,
			window,
		},
	);

	defineStringHelpers(FileBrowser);
	const selection = FileBrowser("file");
	selection.catch(() => {});
	await vi.waitFor(() => expect(listedNames()).toContain("child"));
	document.querySelector('.tile[data-name="child"]').click();
	await vi.waitFor(() => expect(listedNames()).toContain("c.txt"));

	return {
		lsDir,
		selection,
		closeSettingsWith(changes) {
			const $item = document.createElement("li");
			$item.setAttribute("action", "settings");
			menus[0].onclick({ target: $item });
			Object.assign(settings.value.fileBrowser, changes);
			closeSettings();
		},
		goToParent() {
			document.querySelector(`.nav[data-url="${PARENT}"]`).click();
		},
	};
}

// The module runs in its own VM realm, so it needs the app's String helpers there.
function defineStringHelpers(moduleFunction) {
	const { prototype } = moduleFunction.constructor("return String")();
	prototype.capitalize = function () {
		return String(this);
	};
	prototype.hashCode = function () {
		return Buffer.from(String(this)).toString("hex");
	};
}

function createEntry(parentUrl) {
	return (entry) => {
		const name = entry.replace("/", "");
		const isDirectory = entry.endsWith("/");
		return {
			name,
			url: `${parentUrl}/${name}`,
			isDirectory,
			type: isDirectory ? "dir" : "file",
		};
	};
}

function createPage() {
	const $page = document.createElement("wc-page");
	$page.on = () => {};
	$page.hide = () => {
		$page.hiding = true;
		$page.remove();
		$page.onhide();
	};
	const $header = document.createElement("header");
	const $title = document.createElement("span");
	$title.className = "text";
	$header.append($title);
	$page.append($header);
	$page.header = $header;
	Object.defineProperty($page, "body", {
		set: ($body) => $page.append($body),
	});
	return $page;
}

function sortDir(list, { sortByName, showHiddenFiles }) {
	const entries = list.filter(
		({ name }) => showHiddenFiles || !name.startsWith("."),
	);
	if (sortByName) entries.sort((a, b) => a.name.localeCompare(b.name));
	return [
		...entries.filter(({ isDirectory }) => isDirectory),
		...entries.filter(({ isDirectory }) => !isDirectory),
	];
}

function listedNames() {
	return [...document.querySelectorAll("#list .tile")].map(
		($tile) => $tile.dataset.name,
	);
}

function readTemplate(name) {
	return readFileSync(
		path.resolve(`src/pages/fileBrowser/${name}.hbs`),
		"utf8",
	);
}
