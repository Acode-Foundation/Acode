import palette from "components/palette";
import fileIndex from "lib/fileIndex";
import files from "lib/fileList";
import openFile from "lib/openFile";
import { addedFolder } from "lib/openFolder";
import recents from "lib/recents";
import rankMatches from "utils/fuzzyMatch";
import helpers from "utils/helpers";
import paletteItem from "../paletteItem";

/**
 * @typedef {import('components/inputhints').HintModification} HintModification
 */

/**@type {HintModification} */
let hintsModification;

export default async function findFile() {
	palette(
		generateHints,
		onselect,
		strings["type filename"],
		() => {
			files.off("add-file", onAddFile);
			files.off("remove-file", onRemoveFile);
		},
		{ dynamic: true },
	);

	files.on("add-file", onAddFile);
	files.on("remove-file", onRemoveFile);

	/**
	 * Generates hint for inputhints
	 * @param {HintModification} hints Hint modification object
	 */
	async function generateHints(hints, query = "") {
		hintsModification = hints;
		const openFiles = editorManager.files.map(
			({ id, uri, name, location }) => ({
				name,
				path: location
					? helpers.getVirtualPath(location)
					: uri || strings["new file"],
				url: uri || id,
			}),
		);
		const workspaceFiles = [...files(), ...(await queryNativeIndex(query))];
		const items = uniqueByUrl([...openFiles, ...recentFirst(workspaceFiles)]);
		const matches = rankMatches(query, items, ({ name, path, url }) => [
			name,
			path || url,
		]);
		const recentFiles = new Set(recents.files);
		return matches.map((file) => hintItem(file, recentFiles));
	}

	function onselect(value) {
		const unsavedFile = editorManager.getFile(value, "id");
		if (unsavedFile) unsavedFile.makeActive();
		else openFile(value);
	}
}

/**
 * Files of the folders that the native index covers
 * @param {string} query
 * @returns {Promise<Array<{name: string, path: string, url: string}>>}
 */
async function queryNativeIndex(query) {
	const roots = addedFolder
		.filter(({ url, listFiles }) => listFiles && fileIndex.supports(url))
		.map(({ url }) => url);
	if (!roots.length) return [];

	const queries = [{ roots, text: query, fuzzy: true, limit: 300 }];
	if (!query) {
		// The first page of a big folder can miss them.
		queries.push(...recents.files.map((url) => ({ roots, url, limit: 1 })));
	}
	try {
		const results = await Promise.all(
			queries.map((options) => fileIndex.query(options)),
		);
		return results.flatMap(({ entries = [] }) => entries);
	} catch (error) {
		console.warn("Unable to query native file index:", error);
		return [];
	}
}

/**
 * Moves the recent files to the start, the last opened one first
 */
function recentFirst(list) {
	const byUrl = new Map(list.map((file) => [file.url, file]));
	const recent = recents.files.map((url) => byUrl.get(url)).filter(Boolean);
	return [...recent, ...list];
}

function uniqueByUrl(list) {
	const seen = new Set();
	return list.filter(({ url }) => !seen.has(url) && seen.add(url));
}

/**
 * Generates hint item for inputhints
 * @param {{name: string, path: string, url: string}} file
 * @param {Set<string>} [recentFiles]
 * @returns {{text: string, value: string}}
 */
function hintItem({ name, path, url }, recentFiles = new Set(recents.files)) {
	return {
		text: paletteItem({
			title: name,
			detail: path || url,
			icon: helpers.getIconForFile(name),
			badge: recentFiles.has(url) ? strings["recently used"] : "",
			isPath: true,
		}),
		value: url,
	};
}

function onAddFile(file) {
	hintsModification?.add(hintItem(file));
}

function onRemoveFile(file) {
	hintsModification?.remove(hintItem(file));
}
