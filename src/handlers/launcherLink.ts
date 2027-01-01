import { getRegisteredCommands, onCommandAdded } from "cm/commandRegistry";
import toast from "components/toast";
import appLauncher, { isUserApp } from "lib/appLauncher";
import type { LauncherApp } from "lib/appLauncher/types";
import { waitForInitialPluginLoad, waitForSlowPlugins } from "lib/loadPlugins";
import { waitForRestoredTabs } from "lib/restoredTabs";
import closePages from "utils/closePages";
import helpers from "utils/helpers";
import { mayNeedPluginHandler } from "./documentPlugins";

const LAUNCHED_KEY = "launchedAppLink";

/**
 * Opens the app that a phone shortcut was made for, such as
 * `acode://launcher/open/<id>/<key>`.
 * @param id
 * @param mayBeRepeated Whether the system may have delivered this link before
 * the page reloaded
 */
export default async function openLauncherLink(
	id: string,
	mayBeRepeated: boolean,
): Promise<void> {
	if (mayBeRepeated && sessionStorage.getItem(LAUNCHED_KEY) === id) return;
	// A link tapped while Acode runs is also repeated if the page reloads later.
	sessionStorage.setItem(LAUNCHED_KEY, id);

	try {
		const app = await findApp(id);
		if (!app) {
			toast(strings["launcher:not-found"]);
			return;
		}
		await waitForRestoredTabs();
		await closePages();
		await appLauncher.launch(app);
	} catch (error) {
		helpers.error(error as Error);
	}
}

/** Waits for plugins only if the app is theirs or may not work without them. */
async function findApp(id: string): Promise<LauncherApp | undefined> {
	await appLauncher.load();
	const app = appLauncher.get(id);
	if (app && !(await needsPlugins(app))) return app;
	await waitForInitialPluginLoad();
	if (!canLaunch(id)) await waitForSlowPlugin(id);
	return appLauncher.get(id);
}

async function needsPlugins(app: LauncherApp): Promise<boolean> {
	if (!isUserApp(app) || isCommandMissing(app)) return true;
	const { type, value } = app.action;
	if (!["file", "folder", "project"].includes(type)) return false;
	return mayNeedPluginHandler([value]);
}

function canLaunch(id: string): boolean {
	const app = appLauncher.get(id);
	return Boolean(app && !isCommandMissing(app));
}

function isCommandMissing(app: LauncherApp): boolean {
	if (!isUserApp(app) || app.action.type !== "command") return false;
	return !getRegisteredCommands().some(({ name }) => name === app.action.value);
}

/**
 * Startup doesn't wait for a slow plugin, which may still add the app or the
 * command that it runs.
 */
async function waitForSlowPlugin(id: string): Promise<void> {
	let stopListening = () => {};
	const ready = new Promise<void>((resolve) => {
		const check = () => {
			if (canLaunch(id)) resolve();
		};
		const listeners = [appLauncher.onChange(check), onCommandAdded(check)];
		stopListening = () => {
			for (const stop of listeners) stop();
		};
	});
	toast(strings["loading plugins"]);
	try {
		await Promise.race([ready, waitForSlowPlugins()]);
	} finally {
		stopListening();
	}
}
