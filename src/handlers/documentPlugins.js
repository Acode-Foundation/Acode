import fsOperation from "fileSystem";
import toast from "components/toast";
import fileTypeHandler from "lib/fileTypeHandler";
import { LOADED_PLUGINS } from "lib/loadPlugins";
import { EXTERNAL_DOCUMENT_PATTERN } from "lib/openFile";
import closePages, { getTopPage } from "utils/closePages";

const SEARCH_HINT_MS = 6000;

/**
 * Whether a plugin that is still loading may be needed to open these files.
 * @param {string[]} uris
 */
export async function mayNeedPluginHandler(uris) {
	for (const uri of uris) {
		let name;
		try {
			// Content URIs rarely carry the file name; the provider knows it.
			({ name } = await fsOperation(uri).stat());
		} catch {
			return true;
		}
		if (!name) return true;
		// A plugin may register its handler before it is ready to use it.
		if (LOADED_PLUGINS.has(fileTypeHandler.getFileHandler(name)?.id)) continue;
		if (
			EXTERNAL_DOCUMENT_PATTERN.test(name) ||
			fileTypeHandler.mayHavePluginHandler(name)
		)
			return true;
	}
	return false;
}

/**
 * Lists the plugins that open the first of these documents and names them all.
 * @param {string[]} filenames
 * @param {boolean} isFileOpened Whether another file opened, maybe in a page of
 * its plugin
 */
export async function searchPluginFor(filenames, isFileOpened) {
	const isEditorShown = !(isFileOpened && getTopPage()) && (await closePages());
	// The plugin may have loaded while an install dialog kept pages open.
	const unhandled = filenames.filter(
		(name) => !fileTypeHandler.getFileHandler(name),
	);
	if (!unhandled.length) return;
	// Behind a page, the search would be out of reach.
	if (isEditorShown) {
		// Provider names are not URIs: a literal "%" would break URI decoding.
		const [, extension] = EXTERNAL_DOCUMENT_PATTERN.exec(unhandled[0]);
		const { searchModePlugins } = await import(
			"lib/languageModeRecommendations"
		);
		await searchModePlugins(extension.toLowerCase());
	}
	toast(
		strings["document plugin required"].replace("{name}", () =>
			unhandled.join(", "),
		),
		SEARCH_HINT_MS,
	);
}
