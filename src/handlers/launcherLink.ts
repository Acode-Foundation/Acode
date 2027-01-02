import toast from "components/toast";
import appLauncher, { isUserApp } from "lib/appLauncher";
import { isWebApp } from "lib/appLauncher/appFile";
import type { LauncherApp } from "lib/appLauncher/types";
import { waitForInitialPluginLoad, waitForSlowPlugins } from "lib/loadPlugins";
import platform from "lib/platform";
import { waitForRestoredTabs } from "lib/restoredTabs";
import browser from "native/browser";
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
		const { closeWebApp, isWebAppOpen } = await import(
			"lib/appLauncher/webApp"
		);
		// Opening it again would lose what the user typed in it. On Android, the
		// link has closed it already, and reminders don't use the link then.
		if (platform.isIOS && (await isWebAppOpen(id))) return;
		if (!coversTabs(app)) await waitForRestoredTabs();
		await closePages();
		// On iOS, they would stay in front of what the app opens
		await closeWebApp();
		if (platform.isIOS) await browser.close();
		await appLauncher.launch(app);
	} catch (error) {
		helpers.error(error as Error);
	}
}

/** Terminals take a while to restore, which doesn't matter to these apps. */
function coversTabs(app: LauncherApp): boolean {
	if (!isUserApp(app)) return false;
	const { action } = app;
	return ["website", "phoneApp"].includes(action.type) || isWebApp(action);
}

/** Waits for plugins only if the app is theirs or may not work without them. */
async function findApp(id: string): Promise<LauncherApp | undefined> {
	await appLauncher.load();
	const app = appLauncher.get(id);
	if (app && !(await needsPlugins(app))) return app;
	await waitForInitialPluginLoad();
	if (!appLauncher.get(id)) await waitForSlowPlugin(id);
	return appLauncher.get(id);
}

async function needsPlugins(app: LauncherApp): Promise<boolean> {
	if (!isUserApp(app)) return true;
	const { type, value } = app.action;
	// It can use what plugins add to Acode
	if (type === "script") return true;
	return type === "file" && mayNeedPluginHandler([value]);
}

/** Startup doesn't wait for a slow plugin, which may still add the app. */
async function waitForSlowPlugin(id: string): Promise<void> {
	let stopListening = () => {};
	const ready = new Promise<void>((resolve) => {
		stopListening = appLauncher.onChange(() => {
			if (appLauncher.get(id)) resolve();
		});
	});
	toast(strings["loading plugins"]);
	try {
		await Promise.race([ready, waitForSlowPlugins()]);
	} finally {
		stopListening();
	}
}
