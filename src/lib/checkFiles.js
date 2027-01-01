import fsOperation from "fileSystem";
import { Text } from "@codemirror/state";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import { detectEol } from "utils/eol";
import helpers from "utils/helpers";

const filesBeingChecked = new WeakSet();
let checkFileEnabled = true;

Object.defineProperty(checkFiles, "check", {
	set(value) {
		checkFileEnabled = value;
	},
	get() {
		return checkFileEnabled;
	},
});

/**
 * Checks open files for changes made outside the editor
 * @param {(uri: string) => boolean} [providerTest] Only check files of this newly registered provider
 * @returns {Promise<void>}
 */
export default async function checkFiles(providerTest) {
	if (!window.editorManager) return;
	if (!providerTest && checkFileEnabled === false) {
		checkFileEnabled = true;
		return;
	}
	const files = editorManager.files;
	// @ts-check
	/** @type {{ editor: import('@codemirror/view').EditorView }} */
	const { editor } = editorManager;

	for (const file of [...files].reverse()) {
		if (filesBeingChecked.has(file)) continue;
		if (providerTest && !(file.uri && providerTest(file.uri))) continue;
		filesBeingChecked.add(file);
		try {
			await checkFile(file);
		} catch (error) {
			console.warn("Failed to check file", error);
		} finally {
			filesBeingChecked.delete(file);
		}
	}

	/**
	 * @typedef {import('./editorFile').default} EditorFile
	 */

	/**
	 * Checks a file for changes
	 * @param {EditorFile} file File to check
	 * @returns {Promise<void>}
	 */
	async function checkFile(file) {
		if (file?.type !== "editor" || !file.tab || !file.loaded || file.loading)
			return;

		if (file.uri) {
			const fs = fsOperation(file.uri);
			if (!fs) return;
			const exists = fs.exists ? await fs.exists() : true;
			if (!file.tab) return;
			// A provider may register before it is ready to find its files.
			if (!exists && providerTest) return;

			if (!exists && !file.readOnly) {
				file.isUnsaved = true;
				file.uri = null;
				editorManager.onupdate("file-changed");
				editorManager.emit("update", "file-changed");
				await new Promise((resolve) => {
					alert(
						strings.info,
						strings["file has been deleted"].replace("{file}", file.filename),
						resolve,
					);
				});
				return;
			}

			let mtime = null;
			if (file.hasVersionMetadata && file.savedMtime != null) {
				const stat = await fs.stat?.().catch(() => null);
				if (!file.tab) return;
				mtime = helpers.getStatMtime(stat);
				if (mtime != null) {
					if (mtime === file.savedMtime) return;
					const alreadyWarnedConflict =
						file.hasDiskConflict && file.diskMtime === mtime;
					file.markDiskChanged({ mtime });
					if (file.hasDiskConflict) {
						editorManager.onupdate("file-changed");
						editorManager.emit("update", "file-changed");
						console.warn(
							`File changed on disk while unsaved: ${file.filename}`,
						);
						if (!alreadyWarnedConflict) {
							await new Promise((resolve) => {
								alert(
									strings.warning,
									`${file.filename} changed on disk while you have unsaved edits. Saving now may overwrite the external changes.`,
									resolve,
								);
							});
						}
						return;
					}
				}
			}

			if (file.isUnsaved) return;

			const docVersion = file.docVersion;
			const eol = file.eol;
			const savedEol = file.savedEol;
			const eolOverridden = file.eolOverridden;
			const uri = file.uri;
			const text = await fs.readFile(file.encoding);
			if (
				!file.tab ||
				file.isUnsaved ||
				file.uri !== uri ||
				file.docVersion !== docVersion ||
				file.eol !== eol ||
				file.savedEol !== savedEol ||
				file.eolOverridden !== eolOverridden
			) {
				return;
			}
			const diskEol = detectEol(text);
			const diskDoc = Text.of(String(text ?? "").split(/\r\n?|\n/));
			const currentDoc = file.session?.doc;

			if (!currentDoc?.eq?.(diskDoc)) {
				try {
					const confirmation = await confirm(
						strings.warning,
						file.filename + strings["file changed"],
					);

					if (!confirmation || !file.tab) return;

					const cursorPos = editor.getCursorPosition();
					editorManager.getFile(file.id, "id")?.makeActive();

					file.markChanged = false;
					try {
						file.session.setValue(text);
						file.markLoaded({ mtime, eol: diskEol });
					} finally {
						file.markChanged = true;
					}
					await file.flushCacheWrite();
					editor.gotoLine(cursorPos.row, cursorPos.column);
				} catch (error) {
					// ignore
				}
			} else if (file.hasVersionMetadata) {
				file.markLoaded({ mtime, eol: diskEol });
			}
		}
	}

	if (!editorManager.activeFile) {
		app.focus();
	}
}
