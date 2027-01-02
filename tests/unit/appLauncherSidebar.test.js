// @vitest-environment happy-dom
import tag from "html-tag-js";
import { beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

const module = (value) => ({ __esModule: true, default: value });
let sidebarApps;
let $sidebar;

beforeEach(() => {
	localStorage.clear();
	setup();
});

it("sits after notifications, before the apps of plugins", async () => {
	await sidebarApps.loadApps();
	sidebarApps.add("icon", "plugin", "Plugin", () => {});
	expect(icons().map(({ dataset }) => dataset.id)).toEqual([
		"files",
		"search",
		"extensions",
		"notification",
		"app-launcher",
		"plugin",
	]);
});

it("stays in place and selected when it has no apps", async () => {
	localStorage.setItem("sidebarAppsLastSection", "app-launcher");
	setup();
	await sidebarApps.loadApps();
	sidebarApps.ensureActiveApp();
	expect(active()).toEqual(["app-launcher"]);
});

function icons() {
	return [...$sidebar.querySelectorAll("[data-action=sidebar-app]")];
}

function active() {
	return icons()
		.filter(({ classList }) => classList.contains("active"))
		.map(({ dataset }) => dataset.id);
}

function setup() {
	HTMLElement.prototype.get = HTMLElement.prototype.querySelector;
	$sidebar = tag("div", {
		children: [
			tag("div", { className: "app-icons-container" }),
			tag("div", { className: "container" }),
		],
	});
	const globals = { tag, document, localStorage, strings: {} };
	const iconNormalizer = module({ watch() {}, unwatch() {} });
	const SidebarApp = loadSourceModule(
		"src/sidebarApps/sidebarApp.js",
		{
			"utils/motion": { animateEntrance() {} },
			"./iconNormalizer": iconNormalizer,
		},
		globals,
	);
	const app = (id) => module([id, id, id, () => {}]);
	sidebarApps = loadSourceModule(
		"src/sidebarApps/index.js",
		{
			"lib/settings": module({ on() {}, value: {} }),
			"pages/sponsors": module(vi.fn()),
			"./iconNormalizer": iconNormalizer,
			"./sidebarApp": SidebarApp,
			"./files": app("files"),
			"./searchInFiles": app("search"),
			"./extensions": app("extensions"),
			"./notification": app("notification"),
			"./appLauncher": app("app-launcher"),
		},
		globals,
	).default;
	sidebarApps.init($sidebar);
}
