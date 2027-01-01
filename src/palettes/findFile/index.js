import palette from "components/palette";
import fileIndex from "lib/fileIndex";
import files from "lib/fileList";
import openFile from "lib/openFile";
import { addedFolder } from "lib/openFolder";
import recents from "lib/recents";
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
		const list = [];
		const seen = new Set();
		const recentFiles = new Set(recents.files);

		editorManager.files.forEach((file) => {
			const { id, uri, name } = file;
			if (!matchesQuery(query, name, uri)) return;
			let { location = "" } = file;

			if (location) {
				location = helpers.getVirtualPath(location);
			}

			if (uri) seen.add(uri);
			list.push(
				hintItem(
					{
						name,
						path: location || uri || strings["new file"],
						url: uri || id,
					},
					recentFiles,
				),
			);
		});

		files().forEach((file) => {
			if (seen.has(file.url)) return;
			if (!matchesQuery(query, file.name, file.path)) return;
			seen.add(file.url);
			list.push(hintItem(file, recentFiles));
		});

		const nativeRoots = addedFolder
			.filter(({ listFiles }) => listFiles)
			.map(({ url }) => url)
			.filter((url) => fileIndex.supports(url));
		if (nativeRoots.length) {
			try {
				const { entries = [] } = await fileIndex.query({
					roots: nativeRoots,
					text: query,
					limit: 300,
				});
				entries.forEach((file) => {
					if (seen.has(file.url)) return;
					seen.add(file.url);
					list.push(hintItem(file, recentFiles));
				});
			} catch (error) {
				console.warn("Unable to query native file index:", error);
			}
		}
		return list;
	}

	function onselect(value) {
		const unsavedFile = editorManager.getFile(value, "id");
		if (unsavedFile) unsavedFile.makeActive();
		else openFile(value);
	}
}

function matchesQuery(query, ...values) {
	if (!query) return true;
	const normalized = query.toLowerCase();
	return values.some((value) =>
		String(value || "")
			.toLowerCase()
			.includes(normalized),
	);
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
