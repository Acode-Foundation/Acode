import { beforeEach, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => vi.fn());
const alert = vi.hoisted(() => vi.fn());

const renderShortcutIcon = vi.hoisted(() => vi.fn());
const launcher = vi.hoisted(() => ({
	apps: [],
	load: async () => {},
	get: (id) => launcher.apps.find((app) => app.id === id),
}));

vi.mock("fileSystem", () => ({
	default: (url) => ({ exists: async () => url === "plugins/disabled" }),
}));
vi.mock("lib/loadPlugins", () => ({ waitForSlowPlugins: async () => {} }));
vi.mock("lib/appLauncher", () => ({
	default: launcher,
	isUserApp: (app) => "action" in app,
}));
vi.mock("components/toast", () => ({ default: toast }));
vi.mock("dialogs/alert", () => ({ default: alert }));
vi.mock("lib/appLauncher/shortcutIcon", () => ({
	default: renderShortcutIcon,
}));
vi.mock("lib/appLauncher/link", () => ({
	createLauncherLink: (id) => `link:${id}`,
}));

const {
	default: addToWidget,
	removeFromWidget,
	removeMissingFromWidget,
	updateInWidget,
} = await import("lib/appLauncher/widget");

const app = { id: "blog", title: "Blog" };
let apps;
let room;

beforeEach(() => {
	vi.clearAllMocks();
	apps = new Map();
	room = 8;
	launcher.apps = [app];
	renderShortcutIcon.mockImplementation(async () => new Blob(["icon"]));
	vi.stubGlobal("PLUGIN_DIR", "plugins");
	vi.stubGlobal("strings", {
		"launcher:added-to-widget": "added",
		"launcher:add-widget": "one more step",
		"launcher:add-widget-steps": "1. Hold\n2. Tap",
		"launcher:widget-full": "no room",
	});
	vi.stubGlobal("window", {
		system: {
			pinWidgetApp(pinned, resolve) {
				apps.set(pinned.id, pinned);
				resolve();
			},
			unpinWidgetApp(id, resolve) {
				apps.delete(id);
				resolve();
			},
			getWidgetApps: (resolve) => resolve([...apps.values()]),
			getWidgetRoom: (resolve) => resolve(room),
		},
	});
});

it("adds an app with its link and icon", async () => {
	await addToWidget(app);
	expect(apps.get("blog")).toEqual({
		id: "blog",
		label: "Blog",
		uri: "link:blog",
		icon: btoa("icon"),
	});
	expect(toast).toHaveBeenCalledWith("added");
	expect(alert).not.toHaveBeenCalled();
});

it("explains how to add the widget while it isn't on the home screen", async () => {
	room = 0;
	await addToWidget(app);
	expect(apps.has("blog")).toBe(true);
	expect(alert).toHaveBeenCalledWith("one more step", "1. Hold<br>2. Tap");
	expect(toast).not.toHaveBeenCalled();
});

it("says so if the widget on the home screen has no room for the app", async () => {
	room = 1;
	await addToWidget(app);
	expect(alert).not.toHaveBeenCalled();
	await addToWidget({ id: "notes", title: "Notes" });
	expect(alert).toHaveBeenCalledWith("one more step", "no room");
	expect(toast).toHaveBeenCalledOnce();
});

it("updates an edited app only while it is in the widget", async () => {
	await updateInWidget("blog");
	expect(apps.size).toBe(0);
	await addToWidget(app);
	launcher.apps = [{ ...app, title: "My blog" }];
	await updateInWidget("blog");
	expect(apps.get("blog").label).toBe("My blog");
	await removeFromWidget("blog");
	expect(apps.size).toBe(0);
});

it("doesn't bring back an app that is removed while its icon is drawn", async () => {
	await addToWidget(app);
	const finishIcon = delayIcon();
	const updating = updateInWidget("blog");
	const removing = removeFromWidget("blog");
	finishIcon();
	await Promise.all([updating, removing]);
	expect(apps.size).toBe(0);
});

it("ends with the last of two edits, even if the first takes longer", async () => {
	await addToWidget(app);
	const finishIcon = delayIcon();
	const first = updateInWidget("blog");
	launcher.apps = [{ ...app, title: "My blog" }];
	const second = updateInWidget("blog");
	finishIcon();
	await Promise.all([first, second]);
	expect(apps.get("blog").label).toBe("My blog");
});

it("removes apps that are gone, but not those of an installed plugin", async () => {
	const action = { type: "website", value: "example.com" };
	const saved = { id: "blog", title: "Blog", action };
	const loaded = { id: "github", title: "GitHub", pluginId: "github" };
	launcher.apps = [saved, loaded];
	for (const pinned of [
		saved,
		loaded,
		{ id: "terminal", title: "Terminal", action },
		{ id: "notes", title: "Notes", pluginId: "disabled" },
		{ id: "music", title: "Music", pluginId: "uninstalled" },
	])
		await addToWidget(pinned);
	await removeMissingFromWidget();
	expect([...apps.keys()]).toEqual(["blog", "github", "notes"]);
});

function delayIcon() {
	let finish;
	const icon = new Promise((resolve) => {
		finish = () => resolve(new Blob(["icon"]));
	});
	renderShortcutIcon.mockImplementationOnce(() => icon);
	return finish;
}
