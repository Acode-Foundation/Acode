import fsOperation from "fileSystem";
import confirm from "dialogs/confirm";
import Url from "utils/Url";
import appLauncher from "./appLauncher";
import { removeShortcut } from "./appLauncher/shortcut";
import InstallState from "./installState";
import { lockPluginDirectory } from "./pluginDirectoryLock";
import { isNeededByInstall } from "./pluginInstall";

/**
 * Deletes a plugin's files and unloads it.
 * @param {string} id
 * @returns {Promise<void>} rejects while an install needs the plugin
 */
export default async function uninstallPlugin(id) {
	const unlockDirectory = await lockPluginDirectory(id);
	try {
		if (isNeededByInstall(id)) {
			throw new Error(strings["plugin needed by install"]);
		}
		const state = await InstallState.new(id);
		await Promise.all([
			fsOperation(Url.join(PLUGIN_DIR, id)).delete(),
			state.delete(state.storeUrl),
		]);
		document.getElementById(`${id}-mainScript`)?.remove();
		for (const app of appLauncher.getByPlugin(id)) removeShortcut(app.id);
		acode.unmountPlugin(id);
	} finally {
		unlockDirectory();
	}
}

/**
 * @param {string} name plugin name
 * @returns {Promise<boolean>}
 */
export function confirmUninstall(name) {
	return confirm(
		strings.uninstall,
		strings["uninstall plugin confirmation"].replace("{name}", () => name),
		false,
		{ confirmText: strings.uninstall, danger: true },
	);
}
