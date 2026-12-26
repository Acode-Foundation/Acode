// @vitest-environment happy-dom

import { createRequire } from "node:module";
import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { afterEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

createRequire(import.meta.url)("html-tag-js/polyfill");

afterEach(() => {
	document.body.replaceChildren();
	localStorage.clear();
	vi.useRealTimers();
});

it("restores a deferred panel without starting it until the first sidebar tap", () => {
	const { apps, sidebar, toggle } = setup();
	const select = vi.fn();
	apps.add("file", "files", "Files", vi.fn());
	apps.add("star", "saved", "Saved", vi.fn(), false, select, {
		deferUntilVisible: true,
	});
	apps.ensureActiveApp();
	expect(select).not.toHaveBeenCalled();
	toggle.click();
	expect(apps.get("saved").isConnected).toBe(true);
	expect(select).toHaveBeenCalledExactlyOnceWith(apps.get("saved"));
	toggle.click();
	vi.advanceTimersByTime(301);
	toggle.click();
	expect(select).toHaveBeenCalledOnce();
	sidebar.querySelector('[data-id="files"]').click();
	sidebar.querySelector('[data-id="saved"]').click();
	expect(select).toHaveBeenCalledTimes(2);
});

it("cancels a hidden selection on removal and keeps normal selection eager", () => {
	const { apps, toggle } = setup();
	const deferred = vi.fn();
	const manual = vi.fn();
	apps.add("file", "files", "Files", vi.fn(), false, manual);
	apps.add("star", "saved", "Saved", vi.fn(), false, deferred, {
		deferUntilVisible: true,
	});
	apps.remove("saved");
	expect(manual).toHaveBeenCalledExactlyOnceWith(apps.get("files"));
	toggle.click();
	expect(deferred).not.toHaveBeenCalled();
});

function setup() {
	vi.useFakeTimers();
	localStorage.setItem("sidebarAppsLastSection", "saved");
	const globals = {
		app: document.body,
		window: { innerWidth: 390, addEventListener: vi.fn() },
		document,
		tag,
		localStorage,
		strings: {},
	};
	const { default: Sidebar } = loadSourceModule(
		"src/components/sidebar/index.js",
		{
			"./style.scss": {},
			fileSystem: {},
			"components/toast": {},
			"dialogs/confirm": {},
			"dialogs/loader": {},
			"html-tag-js/ref": Ref,
			"lib/actionStack": { push: vi.fn(), remove: vi.fn() },
			"lib/auth": { loginEvents: { addListener: vi.fn() } },
			"lib/config": {},
			"lib/customTab": {},
			"lib/platform": {},
			"utils/helpers": {},
			"utils/safeAreaInsets": () => ({ left: 0, right: 0 }),
			"utils/Url": {},
		},
		globals,
	);
	const toggle = document.createElement("button");
	const sidebar = Sidebar({
		container: document.createElement("main"),
		toggler: toggle,
	});
	const { default: SidebarApp } = loadSourceModule(
		"src/sidebarApps/sidebarApp.js",
		{ "components/sidebar": Sidebar },
		globals,
	);
	const { default: apps } = loadSourceModule(
		"src/sidebarApps/index.js",
		{
			"./sidebarApp": SidebarApp,
			"lib/settings": { on: vi.fn() },
			"pages/sponsors": {},
		},
		globals,
	);
	apps.init(sidebar);
	return { apps, sidebar, toggle };
}
