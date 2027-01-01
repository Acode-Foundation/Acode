import helpers from "utils/helpers";

/** Survives a page reload, which iOS may force at any time, but not a relaunch. */
const SAVED_FILES_KEY = "incomingFiles";

/**
 * @typedef {object} SavedFiles
 * @property {string[]} pending URIs of files that still have to open
 * @property {Array<[string, string]>} waiting URIs and names of documents that
 * need a plugin
 * @property {string[]} persisted URIs of those files that stay readable after
 * the app restarts
 */

/** @returns {SavedFiles} */
export function readSavedFiles() {
	const { pending = [], waiting = [], persisted = [] } =
		helpers.parseJSON(sessionStorage.getItem(SAVED_FILES_KEY)) ?? {};
	return { pending, waiting, persisted };
}

/** @param {SavedFiles} files */
export function writeSavedFiles(files) {
	try {
		sessionStorage.setItem(SAVED_FILES_KEY, JSON.stringify(files));
	} catch (error) {
		console.warn("Unable to remember incoming files", error);
	}
}
