import pinShortcut from "lib/pinShortcut";
import platform from "lib/platform";
import writeOrCreateFile from "utils/writeOrCreateFile";
import { createLauncherLink } from "./link";
import renderShortcutIcon from "./shortcutIcon";
import type { LauncherApp } from "./types";
import { removeFromWidget } from "./widget";

/** Lets the user open an app from the phone's home screen */
export default async function addShortcut(app: LauncherApp): Promise<void> {
	await pinShortcut({
		id: getShortcutId(app.id),
		label: app.title,
		icon: platform.isIOS ? undefined : await saveIcon(app),
		isIconAdaptive: true,
		uri: createLauncherLink(app.id),
	});
}

export function removeShortcut(id: string): void {
	if (platform.isIOS) removeFromWidget(id).catch(console.error);
	window.system.removeShortcut(
		getShortcutId(id),
		() => {},
		console.error,
		strings["launcher:not-found"],
	);
}

function getShortcutId(id: string): string {
	return `launcher-${id}`;
}

async function saveIcon(app: LauncherApp): Promise<string> {
	const fileName = `launcher-icon-${app.id.hashCode()}.png`;
	const image = await renderShortcutIcon(app);
	return writeOrCreateFile(CACHE_STORAGE, fileName, image);
}
