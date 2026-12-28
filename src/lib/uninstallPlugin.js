import fsOperation from "fileSystem";
import confirm from "dialogs/confirm";
import Url from "utils/Url";
import InstallState from "./installState";
import { lockPluginDirectory } from "./pluginDirectoryLock";

/**
 * Deletes a plugin's files and unloads it.
 * @param {string} id
 * @returns {Promise<void>}
 */
export default async function uninstallPlugin(id) {
	const unlockDirectory = await lockPluginDirectory(id);
	try {
		const state = await InstallState.new(id);
		await Promise.all([
			fsOperation(Url.join(PLUGIN_DIR, id)).delete(),
			state.delete(state.storeUrl),
		]);
		document.getElementById(`${id}-mainScript`)?.remove();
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
