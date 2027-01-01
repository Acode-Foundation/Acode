import { EOL_VERSION } from "utils/eol";
import EditorFile from "./editorFile";

/**
 *
 * @param {import('./editorFile').FileOptions[]} files
 */
export default async function restoreFiles(files) {
	const hasRenderedFile = files.some((file) => file.render);
	const localLoads = [];

	files.forEach((file, index) => {
		const render =
			file.render || (!hasRenderedFile && index === files.length - 1);
		const options = {
			...file,
			savedEol: getSavedEol(file),
			render,
			emitUpdate: false,
		};
		const restoredFile = new EditorFile(file.filename, options);
		const load = Promise.resolve(restoredFile.load?.());

		if (file.uri && !/^(?:file|content):/i.test(file.uri)) {
			void load.catch((error) => {
				console.warn(`Failed to preload restored file: ${file.uri}`, error);
			});
			return;
		}

		localLoads.push(load);
	});

	// Finish restoring local documents before startup persistence is enabled.
	// Otherwise the temporary empty sessions can overwrite saved cursor state,
	// and the first visit to an inactive local tab visibly flashes a loading editor.
	// Remote and plugin tabs must not block the plugin startup they depend on.
	await Promise.all(localLoads);
}

// Older versions saved "windows" for any file containing a "\r", so it is read
// from the file again instead of being mistaken for a change made elsewhere.
function getSavedEol({ savedEol, eolVersion }) {
	return savedEol === "windows" && eolVersion !== EOL_VERSION ? null : savedEol;
}
