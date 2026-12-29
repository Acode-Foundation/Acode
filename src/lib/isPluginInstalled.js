import fsOperation from "fileSystem";

/**
 * The manifest is written last, so a folder without one is an unfinished install.
 * @param {string} id plugin id
 * @returns {Promise<boolean>}
 */
export default function isPluginInstalled(id) {
	return fsOperation(PLUGIN_DIR, id, "plugin.json").exists();
}
