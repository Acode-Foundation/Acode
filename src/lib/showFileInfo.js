import fsOperation from "fileSystem";
import dialog from "dialogs/dialog";
import loader from "dialogs/loader";
import { filesize } from "filesize";
import mustache from "mustache";
import helpers from "utils/helpers";
import Url from "utils/Url";
import $_fileInfo from "views/file-info.hbs";
import settings from "./settings";

/**
 * Shows file info
 * @param {String} [url]
 */
export default async function showFileInfo(url) {
	const activeFile = editorManager.activeFile;
	if (!url) url = activeFile?.uri;
	if (!url) {
		if (activeFile?.type === "editor") showUnsavedFileInfo(activeFile);
		return;
	}
	loader.showTitleLoader();
	try {
		const fs = fsOperation(url);
		const stats = await fs.stat();

		let { name, lastModified, length, type } = stats;
		length = filesize(length);
		lastModified = new Date(lastModified).toLocaleString();

		const protocol = Url.getProtocol(url);
		const fileType = String(type || "").toLowerCase();
		const options = {
			name: name.slice(0, name.length - Url.extname(name).length),
			extension: Url.extname(name),
			lastModified,
			length,
			type,
			lang: strings,
			showUri: helpers.getVirtualPath(url),
			isEditor:
				fileType === "text/plain" ||
				(activeFile?.uri === url && activeFile.type === "editor"),
		};

		if (options.isEditor) {
			const value = await fs.readFile(settings.value.defaultFileEncoding);
			Object.assign(options, countText(value));

			if (/s?ftp:/.test(protocol)) {
				options.shareUri = Url.join(CACHE_STORAGE, name);
				const fs = fsOperation(options.shareUri);
				if (await fs.exists()) {
					await fs.delete();
				}
				await fsOperation(CACHE_STORAGE).createFile(name, value);
			}
		}

		renderFileInfo(options);
	} catch (err) {
		helpers.error(err);
	}

	loader.removeTitleLoader();
}

/**
 * Shows info for an editor tab that has not been saved to storage yet.
 * @param {import("./editorFile").default} file
 */
function showUnsavedFileInfo(file) {
	const { filename } = file;
	const value = file.session?.doc?.toString() ?? "";
	renderFileInfo({
		name: filename.slice(0, filename.length - Url.extname(filename).length),
		extension: Url.extname(filename),
		lastModified: strings.none,
		length: filesize(new Blob([value]).size),
		type: "text/plain",
		lang: strings,
		showUri: strings.none,
		isEditor: true,
		...countText(value),
	});
}

function countText(value) {
	return {
		lineCount: value.split("\n").length,
		wordCount: (value.match(/\S+/g) || []).length,
	};
}

function renderFileInfo(options) {
	dialog("", mustache.render($_fileInfo, options), true).onclick((e) => {
		const $target = e.target;
		if ($target instanceof HTMLElement) {
			const action = $target.getAttribute("action");

			if (action === "copy") {
				Bridge.clipboard.copy($target.textContent);
			}
		}
	});
}
