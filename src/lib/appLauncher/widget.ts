import fsOperation from "fileSystem";
import toast from "components/toast";
import alert from "dialogs/alert";
import { waitForSlowPlugins } from "lib/loadPlugins";
import base64 from "native/base64";
import TaskManager from "utils/taskManager";
import Url from "utils/Url";
import appLauncher, { isUserApp } from "./index";
import { createLauncherLink } from "./link";
import renderShortcutIcon from "./shortcutIcon";
import type { LauncherApp } from "./types";

/** An icon takes a while to draw, so a later change must wait for it. */
const changes = new TaskManager("linear");

/**
 * Shows an app in Acode's home screen widget on iOS, which doesn't let an app
 * add icons there. Only the user can add the widget, so explain how if needed.
 */
export default async function addToWidget(app: LauncherApp): Promise<void> {
	await changes.queueTask(() => saveApp(app));
	const room = await new Promise<number>((resolve, reject) =>
		window.system.getWidgetRoom(resolve, reject),
	);
	const position = (await getWidgetApps()).findIndex(({ id }) => id === app.id);
	if (position < room) {
		toast(strings["launcher:added-to-widget"]);
		return;
	}
	const steps = room
		? strings["launcher:widget-full"]
		: strings["launcher:add-widget-steps"];
	alert(strings["launcher:add-widget"], steps.replaceAll("\n", "<br>"));
}

export async function removeFromWidget(id: string): Promise<void> {
	await changes.queueTask(async () => {
		if (!(await isInWidget(id))) return;
		await new Promise<void>((resolve, reject) =>
			window.system.unpinWidgetApp(id, resolve, reject),
		);
	});
}

/** Shows the new title and icon of an app if it is in the widget. */
export async function updateInWidget(id: string): Promise<void> {
	await changes.queueTask(async () => {
		const app = appLauncher.get(id);
		if (app && (await isInWidget(id))) await saveApp(app);
	});
}

export async function isInWidget(id: string): Promise<boolean> {
	return (await getWidgetApps()).some((app) => app.id === id);
}

/**
 * Removes apps that no longer exist. The widget has its own copy of each app,
 * which stays if the app goes in any other way than the user deleting it.
 */
export async function removeMissingFromWidget(): Promise<void> {
	await appLauncher.load();
	await waitForSlowPlugins();
	for (const { id, pluginId } of await getWidgetApps()) {
		if (appLauncher.get(id)) continue;
		// A plugin may be disabled, or add its app later
		if (pluginId && (await isPluginInstalled(pluginId))) continue;
		await removeFromWidget(id);
	}
}

function isPluginInstalled(id: string): Promise<boolean> {
	return fsOperation(Url.join(PLUGIN_DIR, id)).exists();
}

function getWidgetApps(): Promise<WidgetAppSource[]> {
	return new Promise((resolve, reject) =>
		window.system.getWidgetApps(resolve, reject),
	);
}

async function saveApp(app: LauncherApp): Promise<void> {
	const image = await renderShortcutIcon(app);
	const icon = base64.fromArrayBuffer(await image.arrayBuffer());
	await new Promise<void>((resolve, reject) =>
		window.system.pinWidgetApp(
			{
				id: app.id,
				label: app.title,
				uri: createLauncherLink(app.id),
				icon,
				pluginId: isUserApp(app) ? undefined : app.pluginId,
			},
			resolve,
			reject,
		),
	);
}
