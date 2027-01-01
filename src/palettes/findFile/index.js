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

/** Matches to collect before the rest of the native index is left out. */
const ENOUGH_MATCHES = 100;
/** Keeps a search fast in big folders. The likely matches are in the first pages. */
const MAX_PAGES = 5;

/**@type {HintModification} */
let hintsModification;

export default async function findFile() {
	let latestSearch = 0;

	palette(
		generateHints,
		onselect,
		strings["type filename"],
		() => {
			latestSearch++;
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
		const search = ++latestSearch;
		const openFiles = editorManager.files.map(
			({ id, uri, name, location }) => ({
				name,
				path: location
					? helpers.getVirtualPath(uri)
					: uri || strings["new file"],
				url: uri || id,
			}),
		);
		const indexedFiles = await queryNativeIndex(
			query,
			() => search !== latestSearch,
		);
		const workspaceFiles = [...files(), ...indexedFiles];
		const items = uniqueByUrl([...openFiles, ...recentFirst(workspaceFiles)]);
		const matches = rankMatches(query, items, getSearchFields);
		const recentFiles = new Set(recents.files);
		return matches.map((file) => hintItem(file, recentFiles));
	}

	function onselect(value) {
		const unsavedFile = editorManager.getFile(value, "id");
		if (unsavedFile) unsavedFile.makeActive();
		else openFile(value);
	}
}

function getSearchFields({ name, path, url }) {
	return [name, path || url];
}

/**
 * Files of the folders that the native index covers
 * @param {string} query
 * @param {() => boolean} isOutdated Whether the results are no longer needed
 * @returns {Promise<Array<{name: string, path: string, url: string}>>}
 */
async function queryNativeIndex(query, isOutdated) {
	const roots = addedFolder
		.filter(({ url, listFiles }) => listFiles && fileIndex.supports(url))
		.map(({ url }) => url);
	if (!roots.length) return [];

	try {
		if (query) return await queryMatches(roots, query, isOutdated);

		// The first page of a big folder can miss the recent files.
		const results = await Promise.all([
			fileIndex.query({ roots, limit: 300 }),
			...recents.files.map((url) => fileIndex.query({ roots, url, limit: 1 })),
		]);
		return results.flatMap(({ entries = [] }) => entries);
	} catch (error) {
		console.warn("Unable to query native file index:", error);
		return [];
	}
}

/**
 * The index matches letters that are any distance apart, so a page can have
 * few files that really match.
 */
async function queryMatches(roots, query, isOutdated) {
	const matches = [];
	let cursor = 0;
	for (let count = 0; count < MAX_PAGES && !isOutdated(); count++) {
		const page = await fileIndex.query({
			roots,
			text: query,
			fuzzy: true,
			limit: cursor ? 1000 : 300,
			cursor,
		});
		matches.push(...rankMatches(query, page.entries, getSearchFields));
		if (!page.hasMore || matches.length >= ENOUGH_MATCHES) break;
		cursor = page.cursor;
	}
	return matches;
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
