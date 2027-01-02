import fsOperation from "fileSystem";
import helpers from "utils/helpers";
import Url from "utils/Url";
import writeOrCreateFile from "utils/writeOrCreateFile";
import createExampleApps from "./examples";
import isValidUserApp from "./isValidUserApp";
import type { LauncherApp, PluginApp, UserApp } from "./types";
import withWebAppPort from "./webAppPort";

const FILE_NAME = ".app-launcher.json";
const DAMAGED_FILE_NAME = ".app-launcher.damaged.json";

const pluginApps = new Map<string, PluginApp>();
const listeners = new Set<() => void>();
let userApps: UserApp[] = [];
/** Until the first change, the examples are not saved. */
let areExamplesUnsaved = false;
let loading: Promise<void> | undefined;
let saving: Promise<void> = Promise.resolve();

/** The apps in the sidebar's app drawer, from plugins and from the user */
export default {
	/**
	 * Adds a plugin's app, or replaces the one it added before with the same id.
	 * @param app
	 * @param pluginId the plugin that the app belongs to
	 */
	add({ id, title, icon, onclick }: PluginApp, pluginId?: string): void {
		if (typeof id !== "string" || !id)
			throw new TypeError("A launcher app id is required.");
		if (typeof title !== "string" || !title)
			throw new TypeError("A launcher app title is required.");
		if (typeof onclick !== "function")
			throw new TypeError("A launcher app needs an onclick function.");
		pluginApps.set(id, { id, title, icon, onclick, pluginId });
		notify();
		updateHomeScreen([{ id }]);
	},

	/** Removes a plugin's app. */
	remove(id: string): void {
		if (pluginApps.delete(id)) notify();
	},

	/** Removes the apps of a plugin that is unloaded. */
	removeByPlugin(pluginId: string): void {
		const apps = this.getByPlugin(pluginId);
		for (const { id } of apps) pluginApps.delete(id);
		if (apps.length) notify();
	},

	getByPlugin(pluginId: string): PluginApp[] {
		return [...pluginApps.values()].filter((app) => app.pluginId === pluginId);
	},

	get apps(): LauncherApp[] {
		return [...pluginApps.values(), ...userApps];
	},

	get(id: string): LauncherApp | undefined {
		return this.apps.find((app) => app.id === id);
	},

	/** Reads the user's apps once. */
	load(): Promise<void> {
		loading ??= readUserApps();
		return loading;
	},

	/** Adds the apps, each in place of the one with the same id if there is one. */
	async saveUserApps(...saved: UserApp[]): Promise<void> {
		await updateUserApps((apps) => mergeApps(apps, saved));
		updateHomeScreen(saved);
	},

	/**
	 * Adds the apps of a backup. It has the examples too if the user kept them,
	 * so a new install doesn't bring back deleted ones.
	 */
	async restoreUserApps(...restored: UserApp[]): Promise<void> {
		await updateUserApps((apps) =>
			mergeApps(areExamplesUnsaved ? [] : apps, restored),
		);
		updateHomeScreen(restored);
	},

	deleteUserApp(id: string): Promise<void> {
		return updateUserApps((apps) => apps.filter((app) => app.id !== id));
	},

	async launch(app: LauncherApp): Promise<void> {
		if (!isUserApp(app)) {
			await app.onclick();
			return;
		}
		const { default: runAction } = await import("./actions");
		await runAction(app);
	},

	/** @returns a function that stops listening */
	onChange(listener: () => void): () => void {
		listeners.add(listener);
		return () => listeners.delete(listener);
	},
};

export function isUserApp(app: LauncherApp): app is UserApp {
	return "action" in app;
}

function notify(): void {
	for (const listener of listeners) listener();
}

function mergeApps(apps: UserApp[], added: UserApp[]): UserApp[] {
	const appsById = new Map(apps.map((app) => [app.id, app]));
	for (const app of added)
		appsById.set(app.id, withWebAppPort(app, [...appsById.values()]));
	return [...appsById.values()];
}

/** The home screen has its own copy of the title and icon of its apps. */
async function updateHomeScreen(
	apps: Pick<LauncherApp, "id">[],
): Promise<void> {
	try {
		const { updateShortcut } = await import("./shortcut");
		for (const { id } of apps) await updateShortcut(id);
	} catch (error) {
		console.error(error);
	}
}

async function readUserApps(): Promise<void> {
	const file = fsOperation(Url.join(DATA_STORAGE, FILE_NAME));
	if (!(await file.exists())) {
		userApps = createExampleApps();
		areExamplesUnsaved = true;
		notify();
		return;
	}
	const content = (await file.readFile("utf-8")) as string;
	const apps = helpers.parseJSON(content);
	const validApps = Array.isArray(apps) ? apps.filter(isValidUserApp) : [];
	if (!Array.isArray(apps) || validApps.length < apps.length) {
		// The next save replaces the file, so keep what may still be recovered
		await writeOrCreateFile(DATA_STORAGE, DAMAGED_FILE_NAME, content);
		console.error("Launcher apps are damaged, see", DAMAGED_FILE_NAME);
	}
	userApps = validApps;
	notify();
}

/**
 * Changes run one at a time. They fail while the saved apps can't be read, so
 * that those are not overwritten.
 */
function updateUserApps(change: (apps: UserApp[]) => UserApp[]): Promise<void> {
	const update = saving.then(async () => {
		await loading;
		const apps = change(userApps);
		await writeOrCreateFile(DATA_STORAGE, FILE_NAME, JSON.stringify(apps));
		userApps = apps;
		areExamplesUnsaved = false;
		notify();
	});
	saving = update.catch(() => {});
	return update;
}
