import pinShortcut from "lib/pinShortcut";
import platform from "lib/platform";
import TaskManager from "utils/taskManager";
import writeOrCreateFile from "utils/writeOrCreateFile";
import appLauncher from "./index";
import { createLauncherLink } from "./link";
import renderShortcutIcon from "./shortcutIcon";
import type { LauncherApp } from "./types";
import { removeFromWidget, updateInWidget } from "./widget";

/** An icon takes a while to draw, so a later change must wait for it. */
const changes = new TaskManager("linear");

/** Lets the user open an app from the phone's home screen */
export default async function addShortcut(app: LauncherApp): Promise<void> {
	await pinShortcut(await createShortcut(app));
}

/**
 * Shows the new title and icon of an app where the user put it on the home
 * screen. Its shortcut works again if the app was gone for a while.
 */
export async function updateShortcut(id: string): Promise<void> {
	if (platform.isIOS) updateInWidget(id).catch(console.error);
	await changes.queueTask(async () => {
		const app = appLauncher.get(id);
		if (!app || !(await hasShortcut(id))) return;
		const shortcut = await createShortcut(app);
		await new Promise<void>((resolve, reject) =>
			window.system.updateFileShortcut(shortcut, resolve, reject),
		);
	});
}

export function removeShortcut(id: string): void {
	if (platform.isIOS) removeFromWidget(id).catch(console.error);
	changes.queueTask(() => disableShortcut(id)).catch(console.error);
}

function disableShortcut(id: string): Promise<void> {
	return new Promise((resolve, reject) =>
		window.system.removeShortcut(
			getShortcutId(id),
			() => resolve(),
			reject,
			strings["launcher:not-found"],
		),
	);
}

async function hasShortcut(id: string): Promise<boolean> {
	const ids = await new Promise<string[]>((resolve, reject) =>
		window.system.getShortcutIds(resolve, reject),
	);
	return ids.includes(getShortcutId(id));
}

async function createShortcut(app: LauncherApp): Promise<FileShortcut> {
	return {
		id: getShortcutId(app.id),
		label: app.title,
		icon: platform.isIOS ? undefined : await saveIcon(app),
		isIconAdaptive: true,
		uri: createLauncherLink(app.id),
	};
}

function getShortcutId(id: string): string {
	return `launcher-${id}`;
}

async function saveIcon(app: LauncherApp): Promise<string> {
	const fileName = `launcher-icon-${app.id.hashCode()}.png`;
	const image = await renderShortcutIcon(app);
	return writeOrCreateFile(CACHE_STORAGE, fileName, image);
}
