import fsOperation, { hasProvider } from "fileSystem";
import { Text } from "@codemirror/state";
import toast from "components/toast";
import confirm from "dialogs/confirm";
import prompt from "dialogs/prompt";
import select from "dialogs/select";
import recents from "lib/recents";
import FileBrowser from "pages/fileBrowser";
import { detectEol, getEolSeparator } from "utils/eol";
import helpers from "utils/helpers";
import Url from "utils/Url";
import config from "./config";
import EditorFile from "./editorFile";
import openFolder from "./openFolder";
import appSettings from "./settings";

/** @type {WeakMap<EditorFile, number>} */
const saveTimeouts = new WeakMap();
let updateTimeout;

const SELECT_FOLDER = "select-folder";

/**
 * Saves a file to it's location, if file is new, it will ask for location
 * @param {EditorFile} file
 * @param {boolean} [isSaveAs]
 * @param {{automatic?: boolean, savedDoc?: import('@codemirror/state').Text}} [options] Internal save context.
 * @returns {Promise<boolean>}
 */
async function saveFile(
	file,
	isSaveAs = false,
	{ automatic = false, savedDoc: baseline = null } = {},
) {
	// If file is loading, return
	if (!file.loaded || file.loading || !file.tab) return false;
	if (!isSaveAs && file.uri && !hasProvider(file.uri)) {
		if (!automatic)
			toast(
				strings["file provider unavailable"] || "File provider unavailable",
			);
		return false;
	}
	const tab = file.tab;
	let targetUri = file.uri;
	const isCurrent = () => file.tab === tab && file.uri === targetUri;

	/**
	 * If set, new file needs to be created
	 * @type {string}
	 */
	let newUrl;
	/**
	 * File operation object
	 * @type {fsOperation}
	 */
	let fileOnDevice;
	/**
	 * File name, can be changed by user
	 * @type {string}
	 */
	let { filename } = file;
	/**
	 * If file is new
	 * @type {boolean}
	 */
	let isNewFile = false;

	/**
	 * Encoding of file
	 * @type {string}
	 */
	const { encoding } = file;
	/**
	 * File tab bar text element, used to show saving status
	 * @type {HTMLElement}
	 */
	const $text = file.tab.querySelector("span.text");

	if (!file.uri) {
		isNewFile = true;
	} else {
		isSaveAs = isSaveAs ?? file.readOnly;
	}

	if (isSaveAs || isNewFile) {
		const option = await recents.select(
			[[SELECT_FOLDER, strings["select folder"], "folder"]], // options
			"dir", // type
			strings["select folder"], // title
		);
		if (!option || !isCurrent()) return false;

		if (option === SELECT_FOLDER) {
			newUrl = await selectFolder();
		} else {
			newUrl = option.val.url;
		}
		if (!newUrl || !isCurrent()) return false;

		if (isSaveAs) {
			filename = await getfilename(newUrl, file.filename);
		} else {
			filename = await check(newUrl, file.filename);
		}

		// in case if user cancels the dialog
		if (!filename || !isCurrent()) {
			return false;
		}
	}

	$text.textContent = strings.saving + "...";
	file.isSaving = true;
	let saved = false;
	let docChangedDuringFormat = false;

	try {
		if (isSaveAs || newUrl) {
			// if save as or new file
			const fileUri = Url.join(newUrl, filename);
			fileOnDevice = fsOperation(fileUri);

			const exists = await fileOnDevice.exists();
			if (!isCurrent()) return false;

			await runFormatOnSave({ filename, uri: fileUri });
			if (!isCurrent()) return false;

			if (filename !== file.filename) {
				file.filename = filename;
			}
			if (!exists) {
				await fsOperation(newUrl).createFile(filename);
			}
			if (!isCurrent()) return false;

			const openedFile = editorManager.getFile(fileUri, "uri");
			if (openedFile && openedFile !== file) openedFile.uri = null;
			file.uri = fileUri;
			targetUri = fileUri;
			recents.addFile(fileUri);

			const folder = openFolder.find(newUrl);
			if (folder) folder.reload();
		} else {
			fileOnDevice = fsOperation(file.uri);
			if (!fileOnDevice || !isCurrent()) return false;

			const diskText = await fileOnDevice.readFile(encoding);
			const source = Text.of(diskText.split(/\r\n?|\n/));
			if (!isCurrent()) return false;
			let unchanged = source.eq(file.session.doc);
			if (!unchanged && baseline) {
				unchanged = source.eq(baseline);
			} else if (!unchanged && file.savedMtime != null) {
				const stat = await fileOnDevice.stat?.().catch(() => null);
				if (!isCurrent()) return false;
				unchanged = helpers.getStatMtime(stat) === file.savedMtime;
			}
			if (unchanged && file.savedEol === null) {
				file.adoptEol(detectEol(diskText));
			} else if (unchanged && file.savedEol) {
				unchanged = detectEol(diskText) === file.savedEol;
			}
			if (!unchanged) {
				file.hasDiskConflict = true;
				file.refreshUnsavedState();
				editorManager.onupdate("file-changed");
				editorManager.emit("update", "file-changed");
				if (automatic) return false;
				const overwrite = await confirm(
					strings.warning || "Warning",
					`${file.filename}: the source has changed or its saved version could not be verified. Overwrite it with this document?`,
				);
				if (!overwrite || !isCurrent()) return false;
			}

			await runFormatOnSave();
			if (!isCurrent()) return false;
		}

		const savedDoc = file.session?.doc || null;
		const savedVersion = file.docVersion;
		const savedEol = file.eol;
		const data = savedDoc
			? savedDoc.sliceString(0, savedDoc.length, getEolSeparator(savedEol))
			: "";
		if (!isCurrent()) return false;

		await fileOnDevice.writeFile(data, encoding);
		if (!isCurrent()) return false;
		const stat = await fileOnDevice.stat?.().catch(() => null);
		if (!isCurrent()) return false;
		file.markSaved({
			mtime: helpers.getStatMtime(stat),
			savedDoc,
			savedVersion,
			eol: savedEol,
		});
		saved = true;

		if (file.location) {
			recents.addFolder(file.location);
		}

		clearTimeout(saveTimeouts.get(file));
		saveTimeouts.set(
			file,
			setTimeout(() => {
				saveTimeouts.delete(file);
				if (!isCurrent()) return;
				file.isSaving = false;
				if (newUrl) recents.addFile(file.uri);
				editorManager.emit("save-file", file);
				resetText();
			}, editorManager.TIMEOUT_VALUE + 100),
		);
		// Coalesce the session update so saving many files persists state once.
		clearTimeout(updateTimeout);
		updateTimeout = setTimeout(() => {
			editorManager.onupdate("save-file");
			editorManager.emit("update", "save-file");
		}, editorManager.TIMEOUT_VALUE + 100);
		return true;
	} catch (err) {
		if (!automatic && isCurrent() && !err?.alreadyReported) {
			helpers.error(err);
		}
		return false;
	} finally {
		if (!saved && docChangedDuringFormat && file.tab === tab) {
			file.markEdited?.({ exact: true });
			file.scheduleCacheWrite?.();
			editorManager.emit?.("file-content-changed", file);
			editorManager.onupdate?.("file-changed");
			editorManager.emit?.("update", "file-changed");
		}
		if (isCurrent()) {
			if (!saved) file.isSaving = false;
			resetText();
		}
	}

	async function runFormatOnSave(formatOptions = {}) {
		// The format command works on the active editor, so only format when the
		// file being saved is the one shown (bulk saves cover background tabs).
		if (!appSettings.value.formatOnSave || editorManager.activeFile !== file) {
			return;
		}
		const previousMarkChanged = file.markChanged;
		const docBeforeFormat = file.session?.doc || null;
		file.markChanged = false;
		try {
			await acode.exec("format", false, {
				throwOnError: true,
				...formatOptions,
			});
		} finally {
			file.markChanged = previousMarkChanged;
			const docAfterFormat = file.session?.doc || null;
			if (
				docAfterFormat &&
				(!docBeforeFormat || !docAfterFormat.eq(docBeforeFormat))
			) {
				docChangedDuringFormat = true;
			}
		}
	}

	function resetText() {
		setTimeout(() => {
			if (isCurrent()) $text.textContent = file.filename;
		}, editorManager.TIMEOUT_VALUE);
	}

	async function selectFolder() {
		const dir = await FileBrowser(
			"folder",
			strings[`save file${isSaveAs ? " as" : ""}`],
		);
		return dir.url;
	}

	async function getfilename(url, name) {
		let filename = await prompt(
			strings["enter file name"],
			name || "",
			strings["new file"],
			{
				match: config.FILE_NAME_REGEX,
				required: true,
			},
		);

		filename = helpers.fixFilename(filename);
		if (!filename) return null;
		return await check(url, filename);
	}

	async function check(url, filename) {
		const pathname = Url.join(url, filename);

		const fs = fsOperation(pathname);
		if (!(await fs.exists())) return filename;

		const action = await select(strings["file already exists"], [
			["overwrite", strings.overwrite],
			["newname", strings["enter file name"]],
		]);

		if (action === "newname") {
			filename = await getfilename(url, filename);
		}

		return filename;
	}
}

export default saveFile;
