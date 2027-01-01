import fsOperation from "fileSystem";
import { selectAll } from "@codemirror/commands";
import { focusEditorIfEditable } from "cm/editorReadOnly";
import Sidebar from "components/sidebar";
import { loadTerminalManager } from "components/terminal/loader";
import confirm from "dialogs/confirm";
import loader from "dialogs/loader";
import prompt from "dialogs/prompt";
import select from "dialogs/select";
import actions from "handlers/quickTools";
import recents from "lib/recents";
// Loading these on demand leaves nothing focused after a quicktools shortcut, so
// iOS starts hiding the keyboard and the palette closes as soon as it opens.
import changeMode from "palettes/changeMode";
import commandPalette from "palettes/commandPalette";
import findFile from "palettes/findFile";
import { getColorRange } from "utils/color/regex";
import helpers from "utils/helpers";
import Url from "utils/Url";
import checkFiles from "./checkFiles";
import config from "./config";
import EditorFile, { AUTO_SAVE } from "./editorFile";
import { loadFileBrowser } from "./lazyImports";
import openFile from "./openFile";
import openFolder from "./openFolder";
import platform from "./platform";
import runLazily from "./runLazily";
import saveState, { deferSaveState } from "./saveState";
import appSettings from "./settings";
import showFileInfo from "./showFileInfo";

function getTabCloseSelectionOptions() {
	return {
		unsavedWarning:
			strings["unsaved selected tabs warning"] ||
			"Some selected tabs are not saved. Choose what to do.",
		saveLabel: strings["save selected tabs"] || "Save selected tabs",
		closeLabel: strings["close selected tabs"] || "Close selected tabs",
		saveWarning:
			strings["save selected tabs warning"] ||
			"Are you sure you want to save and close the selected tabs?",
		closeWarning:
			strings["close selected tabs warning"] ||
			"Are you sure you want to close the selected tabs? You will lose the unsaved changes and this action cannot be reversed.",
	};
}

function resolveReferenceFile(referenceFile) {
	const { activeFile, getFile } = editorManager;

	if (!referenceFile) return activeFile;
	if (typeof referenceFile === "string") {
		return getFile(referenceFile, "id") || activeFile;
	}
	if (referenceFile?.id) {
		return getFile(referenceFile.id, "id") || null;
	}

	return referenceFile;
}

/**
 * Resolve a file reference strictly by identity, without falling back to the
 * active file.
 *
 * Used by commands that target one specific tab (e.g. the tab a context menu
 * was opened on). If the referenced file no longer exists, these commands must
 * do nothing instead of silently acting on whatever is currently active — a
 * stale menu would otherwise close the wrong tab.
 * @param {string|object} referenceFile
 * @returns {EditorFile|null}
 */
function resolveExactFile(referenceFile) {
	const { getFile } = editorManager;

	if (!referenceFile) return null;
	if (typeof referenceFile === "string") {
		return getFile(referenceFile, "id") || null;
	}
	if (referenceFile?.id) {
		return getFile(referenceFile.id, "id") || null;
	}

	return referenceFile;
}

export function canSaveFile(file = editorManager.activeFile) {
	return (
		(file?.type === "editor" || file?.canSave === true) &&
		file.canSave !== false &&
		typeof file.save === "function" &&
		typeof file.saveAs === "function"
	);
}

function getTabsRelativeToFile(side, referenceFile) {
	const file = resolveReferenceFile(referenceFile);
	const files = editorManager.getPaneFiles?.(file) || editorManager.files;
	const activeIndex = files.indexOf(file);

	if (activeIndex === -1) return [];

	switch (side) {
		case "left":
			return files.slice(0, activeIndex);
		case "right":
			return files.slice(activeIndex + 1);
		case "others":
			return files.filter((_, index) => index !== activeIndex);
		default:
			return [];
	}
}

async function closeTabs(files, options = {}) {
	const closableFiles = files.filter((file) => file && !file.pinned);
	if (!closableFiles.length) return false;

	const {
		unsavedWarning = strings["unsaved files warning"],
		saveLabel = strings["save all"],
		closeLabel = strings["close all"],
		saveWarning = strings["save all warning"],
		closeWarning = strings["close all warning"],
	} = options;

	let save = false;
	const unsavedFiles = closableFiles.filter((file) => file.isUnsaved).length;
	if (unsavedFiles) {
		const confirmation = await confirm(strings["warning"], unsavedWarning);
		if (!confirmation) return false;

		const option = await select(strings["select"], [
			["save", saveLabel],
			["close", closeLabel],
			["cancel", strings["cancel"]],
		]);
		if (!option || option === "cancel") return false;

		if (option === "save") {
			const doSave = await confirm(strings["warning"], saveWarning);
			if (!doSave) return false;
			save = true;
		} else {
			const doClose = await confirm(strings["warning"], closeWarning, false, {
				confirmText: strings.close,
				danger: true,
			});
			if (!doClose) return false;
		}
	}

	// Files that could not be saved stay open so no changes are lost.
	const failed = save ? await saveFiles(closableFiles) : new Set();
	await removeFiles(closableFiles.filter((file) => !failed.has(file)));
	return !failed.size;
}

const SAVE_CONCURRENCY = 4;

/**
 * Local and SAF files are independent, so they can be written in parallel.
 * Remote providers (e.g. SFTP) share a connection and must save one by one.
 * @param {string} uri
 */
function canSaveInParallel(uri) {
	return /^(file|content):/.test(uri);
}

/**
 * Saves every unsaved file in `files`, showing progress while doing so.
 * Files with a location are first saved without prompting (local files a few
 * at a time, remote files one by one); anything that needs input (new files,
 * conflicts, errors) is then saved one at a time with the usual dialogs.
 * @param {EditorFile[]} files
 * @returns {Promise<Set<EditorFile>>} Files that are still unsaved.
 */
async function saveFiles(files) {
	const failed = new Set();
	const pending = files.filter((file) => file.isUnsaved);
	const parallel = [];
	const serial = [];
	const interactive = [];
	for (const file of pending) {
		if (!canSaveFile(file)) failed.add(file);
		else if (!file.uri) interactive.push(file);
		else if (canSaveInParallel(file.uri)) parallel.push(file);
		else serial.push(file);
	}

	const total = parallel.length + serial.length;
	let done = 0;
	const progress =
		total > 1 ? loader.create(strings.saving, `0 / ${total}`) : null;
	const drain = async (queue) => {
		while (queue.length) {
			const file = queue.shift();
			if (!(await trySave(file, AUTO_SAVE))) interactive.push(file);
			progress?.setMessage(`${++done} / ${total}`);
		}
	};
	try {
		await Promise.all(
			Array.from({ length: Math.min(SAVE_CONCURRENCY, parallel.length) }, () =>
				drain(parallel),
			),
		);
		await drain(serial);
	} finally {
		progress?.destroy();
	}

	for (const file of interactive) {
		if (!(await trySave(file))) failed.add(file);
	}

	if (pending.length > 1) {
		const message = failed.size
			? strings["files not saved count"] || "Files not saved: {count}"
			: strings["files saved count"] || "Files saved: {count}";
		toast(
			message.replace(
				"{count}",
				String(failed.size || pending.length - failed.size),
			),
		);
	}
	return failed;
}

/**
 * @param {EditorFile} file
 * @param {symbol} [origin]
 * @returns {Promise<boolean>} Whether the file has no unsaved changes left.
 */
async function trySave(file, origin) {
	try {
		const saved = await file.save(origin);
		return saved !== false && !file.hasUnsavedChanges?.() && !file.isUnsaved;
	} catch (error) {
		helpers.error(error);
		return false;
	}
}

/**
 * Closes `files` without prompting. Background tabs are closed before the
 * active ones so no tab gets activated (and rendered) only to be closed, and
 * the tab list and session are updated once at the end instead of per tab.
 * @param {EditorFile[]} files
 */
async function removeFiles(files) {
	const { activeFile } = editorManager;
	const isPaneActive = (file) =>
		editorManager.getFilePane?.(file)?.activeFile === file;
	const rank = (file) => {
		if (file === activeFile) return 2;
		return isPaneActive(file) ? 1 : 0;
	};
	const ordered = [...files].sort((a, b) => rank(a) - rank(b));

	const removeAll = async () => {
		for (const file of ordered) {
			await file.remove(true, { silentPinned: true });
		}
	};
	await deferSaveState(() =>
		editorManager.batchFileRemoval
			? editorManager.batchFileRemoval(removeAll)
			: removeAll(),
	);
}

const commands = {
	async "run-tests"() {
		const { runAllTests } = await import(
			/* webpackChunkName: "tester" */ "test/tester"
		);
		await runAllTests();
	},
	async "close-all-tabs"() {
		return closeTabs(editorManager.files);
	},
	/**
	 * Close every tab shown in the same tab group (pane tab bar) as the
	 * reference file. In the sidebar layout all tabs belong to one visible
	 * group, so all open files are closed.
	 *
	 * Resolved strictly: if the referenced file is gone (e.g. a stale context
	 * menu), do nothing rather than closing an unrelated group.
	 */
	async "close-tabs-in-group"(referenceFile) {
		const file = referenceFile
			? resolveExactFile(referenceFile)
			: editorManager.activeFile;
		if (!file) return false;

		const { openFileListPos } = appSettings.value;
		const isPaneTabLayout =
			openFileListPos === appSettings.OPEN_FILE_LIST_POS_HEADER ||
			openFileListPos === appSettings.OPEN_FILE_LIST_POS_BOTTOM;
		const files = isPaneTabLayout
			? editorManager.getPaneFiles?.(file) || editorManager.files
			: editorManager.files;
		return closeTabs(files);
	},
	async "close-tabs-to-left"(referenceFile) {
		return closeTabs(
			getTabsRelativeToFile("left", referenceFile),
			getTabCloseSelectionOptions(),
		);
	},
	async "close-tabs-to-right"(referenceFile) {
		return closeTabs(
			getTabsRelativeToFile("right", referenceFile),
			getTabCloseSelectionOptions(),
		);
	},
	async "close-other-tabs"(referenceFile) {
		return closeTabs(
			getTabsRelativeToFile("others", referenceFile),
			getTabCloseSelectionOptions(),
		);
	},
	async "save-all-changes"() {
		const doSave = await confirm(
			strings["warning"],
			strings["save all changes warning"],
		);
		if (!doSave) return;
		const failed = await saveFiles([...editorManager.files]);
		return !failed.size;
	},
	"close-current-tab"() {
		editorManager.activeFile?.remove();
	},
	/**
	 * Close the tab of the given file (which may not be the active file).
	 *
	 * Resolved strictly by identity: if an explicit id is provided but that tab
	 * no longer exists (e.g. the menu went stale), this returns false instead of
	 * falling back to the active file and closing the wrong tab.
	 */
	"close-tab"(referenceFile) {
		const file = referenceFile
			? resolveExactFile(referenceFile)
			: editorManager.activeFile;
		if (!file) return false;
		return file.remove();
	},
	"new-pane"() {
		return editorManager.createPane?.();
	},
	"split-pane"() {
		return editorManager.splitPane?.();
	},
	"split-pane-right"() {
		return editorManager.splitPaneRight?.();
	},
	"split-pane-down"() {
		return editorManager.splitPaneDown?.();
	},
	"close-pane"() {
		return editorManager.closeActivePane?.();
	},
	"focus-next-pane"() {
		return editorManager.focusNextPane?.();
	},
	"focus-previous-pane"() {
		return editorManager.focusPreviousPane?.();
	},
	"focus-pane-left"() {
		return editorManager.focusPaneByDirection?.("left");
	},
	"focus-pane-right"() {
		return editorManager.focusPaneByDirection?.("right");
	},
	"focus-pane-up"() {
		return editorManager.focusPaneByDirection?.("up");
	},
	"focus-pane-down"() {
		return editorManager.focusPaneByDirection?.("down");
	},
	"move-tab-to-new-pane"() {
		return editorManager.moveActiveFileToNewPane?.();
	},
	"move-tab-to-new-pane-down"() {
		return editorManager.moveActiveFileToNewPane?.("vertical");
	},
	"toggle-pin-tab"(referenceFile) {
		resolveReferenceFile(referenceFile)?.togglePinned?.();
	},
	console() {
		void runLazily(true, "inapp");
	},
	"check-files"() {
		if (!appSettings.value.checkFiles) return;
		checkFiles();
	},
	"command-palette"() {
		commandPalette();
	},
	"disable-fullscreen"() {
		app.classList.remove("fullscreen-mode");
		this["resize-editor"]();
	},
	"enable-fullscreen"() {
		app.classList.add("fullscreen-mode");
		this["resize-editor"]();
	},
	async encoding() {
		const { default: changeEncoding } = await import(
			/* webpackChunkName: "changeEncoding" */ "palettes/changeEncoding"
		);
		changeEncoding();
	},
	exit() {
		navigator.app.exitApp();
	},
	"edit-with"() {
		const { activeFile } = editorManager;
		if (!activeFile?.uri) return;
		activeFile.editWith?.();
	},
	"find-file"() {
		findFile();
	},
	async files() {
		const FileBrowser = await loadFileBrowser();
		FileBrowser("both").then(FileBrowser.open).catch(FileBrowser.openError);
	},
	find() {
		actions("search");
	},
	"file-info"(url) {
		showFileInfo(url);
	},
	async goto() {
		const lastLine = editorManager.editor?.state?.doc?.lines;
		const message = lastLine
			? `${strings["enter line number"]} (1..${lastLine})`
			: strings["enter line number"];
		const res = await prompt(message, "", "number", {
			placeholder: "line.column",
		});

		if (!res) return;
		const [lineStr, colStr] = String(res).split(".");
		editorManager.editor.gotoLine(lineStr, colStr);
	},
	async "new-file"() {
		let filename = await prompt(strings["enter file name"], "", "filename", {
			match: config.FILE_NAME_REGEX,
			required: true,
		});

		filename = helpers.fixFilename(filename);
		if (!filename) return;

		new EditorFile(filename, {
			isUnsaved: false,
		});
	},
	"next-file"() {
		const files =
			editorManager.getPaneFiles?.(editorManager.activeFile) ||
			editorManager.files;
		const len = files.length;
		let fileIndex = files.indexOf(editorManager.activeFile);

		if (!len || fileIndex === -1) return;

		if (fileIndex === len - 1) fileIndex = 0;
		else ++fileIndex;

		files[fileIndex].makeActive();
	},
	"next-file-history"() {
		editorManager.openNextEditorFromHistory?.();
	},
	async open(page) {
		switch (page) {
			case "settings":
				(
					await import(
						/* webpackChunkName: "mainSettings" */ "settings/mainSettings"
					)
				).default();
				break;

			case "help":
				(
					await import(
						/* webpackChunkName: "helpSettings" */ "settings/helpSettings"
					)
				).default();
				break;

			case "problems":
				(
					await import(
						/* webpackChunkName: "problems" */ "pages/problems/problems"
					)
				).default();
				break;

			case "plugins":
				(
					await import(/* webpackChunkName: "plugins" */ "pages/plugins")
				).default();
				break;

			case "file_browser":
				(await loadFileBrowser())();
				break;

			case "about":
				(await import(/* webpackChunkName: "about" */ "pages/about")).default();
				break;

			default:
				return;
		}
		editorManager.editor.contentDOM.blur();
	},
	"open-with"() {
		const { activeFile } = editorManager;
		if (!activeFile?.uri) return;
		activeFile.openWith?.();
	},
	reload() {
		const { activeFile } = editorManager;
		if (!activeFile?.uri) return;

		activeFile.reload?.();
	},
	async "open-file"() {
		editorManager.editor.contentDOM.blur();
		const FileBrowser = await loadFileBrowser();
		FileBrowser("file")
			.then(FileBrowser.openFile)
			.catch(FileBrowser.openFileError);
	},
	async "open-folder"() {
		editorManager.editor.contentDOM.blur();
		const FileBrowser = await loadFileBrowser();
		FileBrowser("folder")
			.then(FileBrowser.openFolder)
			.catch(FileBrowser.openFolderError);
	},
	"prev-file"() {
		const files =
			editorManager.getPaneFiles?.(editorManager.activeFile) ||
			editorManager.files;
		const len = files.length;
		let fileIndex = files.indexOf(editorManager.activeFile);

		if (!len || fileIndex === -1) return;

		if (fileIndex === 0) fileIndex = len - 1;
		else --fileIndex;

		files[fileIndex].makeActive();
	},
	"prev-file-history"() {
		editorManager.openPreviousEditorFromHistory?.();
	},
	"read-only"() {
		const file = editorManager.activeFile;
		file.editable = !file.editable;
	},
	recent() {
		recents.select().then((res) => {
			if (!res) return;
			const { type } = res;
			if (helpers.isFile(type)) {
				openFile(res.val, {
					render: true,
				}).catch((err) => {
					helpers.error(err);
				});
			} else if (helpers.isDir(type)) {
				openFolder(res.val.url, res.val.opts);
			} else if (res === "clear") {
				recents.clear();
			}
		});
	},
	replace() {
		this.find();
	},
	"resize-editor"() {
		// TODO : Codemirror
		//editorManager.editor.resize(true);
	},
	async "open-inapp-browser"(url) {
		const { default: browser } = await import(
			/* webpackChunkName: "browserPlugin" */ "native/browser"
		);
		browser.open(url);
	},
	run() {
		const { activeFile } = editorManager;
		activeFile?.[
			appSettings.value.useCurrentFileForPreview ? "runFile" : "run"
		]?.();
	},
	"run-file"() {
		editorManager.activeFile?.runFile?.();
	},
	async save(showToast) {
		try {
			const { activeFile } = editorManager;
			if (!canSaveFile(activeFile)) return;
			const saved = await activeFile.save();
			if (showToast && saved === true) {
				toast(strings["file saved"]);
			}
		} catch (error) {
			helpers.error(error);
		}
	},
	async "save-as"(showToast) {
		try {
			const { activeFile } = editorManager;
			if (!canSaveFile(activeFile)) return;
			const saved = await activeFile.saveAs();
			if (showToast && saved === true) {
				toast(strings["file saved"]);
			}
		} catch (error) {
			helpers.error(error);
		}
	},
	"save-state"() {
		saveState();
	},
	share() {
		const { activeFile } = editorManager;
		if (!activeFile?.uri) return;
		activeFile.share?.();
	},
	async "pin-file-shortcut"() {
		const file = editorManager.activeFile;
		if (!file?.uri) {
			toast(strings["save file before home shortcut"]);
			return;
		}

		if (typeof system?.pinFileShortcut !== "function") {
			toast(strings["pin shortcuts not supported"]);
			return;
		}

		const { uri, filename } = file;
		const label = filename;
		const description = filename;

		let id = uri.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
		if (!id) {
			id = helpers.uuid();
		}
		if (id.length > 40) {
			id = id.slice(-40);
		}
		id = `file-${id}`;

		const shortcut = {
			id,
			label,
			description,
			uri,
		};

		const requestShortcut = new Promise((resolve, reject) => {
			system.pinFileShortcut(
				shortcut,
				() => resolve(true),
				(err) => reject(err),
			);
		});

		try {
			await requestShortcut;
			toast(strings["shortcut request sent"]);
		} catch (error) {
			if (
				typeof error === "string" &&
				error.toLowerCase().includes("not supported")
			) {
				toast(strings["pin shortcuts not supported"]);
				return;
			}
			helpers.error(error);
		}
	},
	syntax() {
		changeMode();
	},
	async "change-app-theme"() {
		const { default: changeTheme } = await import(
			/* webpackChunkName: "changeTheme" */ "palettes/changeTheme"
		);
		changeTheme("app");
	},
	async "change-editor-theme"() {
		const { default: changeTheme } = await import(
			/* webpackChunkName: "changeTheme" */ "palettes/changeTheme"
		);
		changeTheme("editor");
	},
	async "reload-settings"() {
		const { default: reloadSettings } = await import("./reloadSettings");
		await reloadSettings();
	},
	"toggle-fullscreen"() {
		app.classList.toggle("fullscreen-mode");
		this["resize-editor"]();
	},
	"toggle-sidebar"() {
		Sidebar.toggle();
	},
	"toggle-menu"() {
		tag.get("[action=toggle-menu]")?.click();
	},
	"toggle-editmenu"() {
		tag.get("[action=toggle-edit-menu")?.click();
	},
	async "insert-color"(view) {
		const editor = view || editorManager.editor;
		const range = getColorRange(editor.state);
		let defaultColor = "";

		if (range) {
			try {
				defaultColor = editor.state.doc.sliceString(range.from, range.to);
			} catch (_) {
				defaultColor = "";
			}
		}

		editor.contentDOM.blur();
		const wasFocused = editorManager.activeFile.focused;
		let res;
		try {
			const { default: color } = await import(
				/* webpackChunkName: "colorDialog" */ "dialogs/color"
			);
			res = await color(defaultColor, () => {
				if (wasFocused) {
					focusEditorIfEditable(editor);
				}
			});
		} catch (_) {
			return;
		}

		if (range) {
			editor.dispatch({
				changes: { from: range.from, to: range.to, insert: res },
			});
			return;
		}
		editor.insert(res);
	},
	copy() {
		editorManager.editor.execCommand("copy");
	},
	cut() {
		editorManager.editor.execCommand("cut");
	},
	paste() {
		editorManager.editor.execCommand("paste");
	},
	"select-all"() {
		const { editor } = editorManager;
		selectAll(editor);
	},
	async rename(file) {
		file = file || editorManager.activeFile;

		if (file.SAFMode === "single") {
			alert(strings.info, strings["unable to rename"]);
			return;
		}

		let newname = await prompt(strings.rename, file.filename, "filename", {
			match: config.FILE_NAME_REGEX,
			capitalize: false,
		});

		newname = helpers.fixFilename(newname);
		if (!newname || newname === file.filename) return;

		const { uri } = file;
		if (uri) {
			const fs = fsOperation(uri);
			try {
				let newUri;
				if (uri.startsWith("content://com.termux.documents/tree/")) {
					// Special handling for Termux content files
					const newFilePath = Url.join(Url.dirname(uri), newname);
					const content = await fs.readFile();
					await fsOperation(Url.dirname(uri)).createFile(newname, content);
					await fs.delete();
					newUri = newFilePath;
				} else {
					newUri = await fs.renameTo(newname);
				}
				const stat = await fsOperation(newUri).stat();

				newname = stat.name;
				file.uri = newUri;
				file.filename = newname;

				openFolder.renameItem(uri, newUri, newname);
				toast(strings["file renamed"]);
			} catch (err) {
				helpers.error(err);
			}
		} else {
			file.filename = newname;
		}
	},
	async format(selectIfNull) {
		const { editor, activeFile } = editorManager;
		const pos = editor.getCursorPosition();

		const didFormat = await acode.format(selectIfNull);
		if (didFormat && editorManager.activeFile === activeFile) {
			// Restore cursor position after formatting (pos.row is now 1-based)
			editor.gotoLine(pos.row, pos.column);
		}
	},
	async eol() {
		if (editorManager.activeFile?.type !== "editor") return;
		const eol = await select(strings["new line mode"], ["unix", "windows"], {
			default: editorManager.activeFile.eol,
		});
		if (eol) editorManager.activeFile.eol = eol;
	},
	"open-log-file"() {
		openFile(Url.join(DATA_STORAGE, config.LOG_FILE_NAME));
	},
	"copy-device-info"() {
		let webviewInfo = {};
		let appInfo = {};
		const getWebviewInfo = new Promise((resolve, reject) => {
			system.getWebviewInfo(
				(res) => {
					webviewInfo = res;
					resolve();
				},
				(error) => {
					console.error("Error getting WebView info:", error);
					reject(error);
				},
			);
		});
		const getAppInfo = new Promise((resolve, reject) => {
			system.getAppInfo(
				(res) => {
					appInfo = res;
					resolve();
				},
				(error) => {
					console.error("Error getting app info:", error);
					reject(error);
				},
			);
		});

		Promise.all([getWebviewInfo, getAppInfo])
			.then(() => {
				let info = `Device Information:
WebView Info:
		Package Name: ${webviewInfo?.packageName || "N/A"}
		Version: ${webviewInfo?.versionName || "N/A"}

App Info:
		Name: ${appInfo?.label || "N/A"}
		Package Name: ${appInfo?.packageName || "N/A"}
		Version: ${appInfo?.versionName || "N/A"}
		Version Code: ${appInfo?.versionCode || "N/A"}

Device Info:
		${platform.isIOS ? "iOS" : "Android"} Version: ${device?.version || "N/A"}
		Manufacturer: ${device?.manufacturer || "N/A"}
		Model: ${device?.model || "N/A"}
		Platform: ${device?.platform || "N/A"}
		Bridge Version: ${device?.runtimeVersion || "N/A"}

Screen Info:
		Width: ${screen?.width || "N/A"}
		Height: ${screen?.height || "N/A"}
		Color Depth: ${screen?.colorDepth || "N/A"}

Additional Info:
		Language: ${navigator?.language || "N/A"}
		User Agent: ${navigator?.userAgent || "N/A"}
`;

				// Copy the info to clipboard
				if (Bridge.clipboard) {
					Bridge.clipboard.copy(info);
				}
			})
			.catch((error) => {
				console.error("Error getting device info:", error);
				toast("Failed to get device info");
			});
	},
	async "new-terminal"() {
		try {
			const TerminalManager = await loadTerminalManager();
			await TerminalManager.createServerTerminal();
		} catch (error) {
			console.error("Failed to create terminal:", error);
			window.toast("Failed to create terminal");
		}
	},
	async "running-processes"() {
		const { default: RunningProcesses } = await import(
			"pages/runningProcesses"
		);
		RunningProcesses();
	},
	async welcome() {
		const { default: openWelcomeTab } = await import(
			/* webpackChunkName: "welcome" */ "pages/welcome/welcome"
		);
		openWelcomeTab();
	},
	async "key-bindings"() {
		const { default: openKeyBindingsTab } = await import(
			/* webpackChunkName: "keyBindings" */ "pages/keyBindings"
		);
		openKeyBindingsTab();
	},
	async "toggle-inspector"() {
		const devTools = (await import("lib/devTools")).default;
		devTools.toggle();
	},
	async "open-inspector"() {
		const devTools = (await import("lib/devTools")).default;
		devTools.show();
	},
	async "lsp-info"() {
		const { showLspInfoDialog } = await import("components/lspInfoDialog");
		showLspInfoDialog();
	},
};

if (!platform.localExecution) {
	delete commands["new-terminal"];
	delete commands["running-processes"];
}
if (!platform.appExit) delete commands.exit;
if (!platform.androidIntents) {
	delete commands["edit-with"];
	delete commands["pin-file-shortcut"];
}
export default commands;
