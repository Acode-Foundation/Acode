import helpers from "utils/helpers";

/** Survives a page reload, which iOS may force at any time, but not a relaunch. */
const SAVED_FILES_KEY = "incomingFiles";

/**
 * @typedef {object} SavedFiles
 * @property {string[]} pending URIs of files that still have to open
 * @property {Array<[string, string]>} waiting URIs and names of documents that
 * need a plugin
 */

/** @returns {SavedFiles} */
export function readSavedFiles() {
	const { pending = [], waiting = [] } =
		helpers.parseJSON(sessionStorage.getItem(SAVED_FILES_KEY)) ?? {};
	return { pending, waiting };
}

/** @param {SavedFiles} files */
export function writeSavedFiles(files) {
	try {
		sessionStorage.setItem(SAVED_FILES_KEY, JSON.stringify(files));
	} catch (error) {
		console.warn("Unable to remember incoming files", error);
	}
}
