import fsOperation from "fileSystem";
import { Text } from "@codemirror/state";
import { getModeForPath } from "cm/modelist";
import AudioPlayer from "components/audioPlayer";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import loader from "dialogs/loader";
import { reopenWithNewEncoding } from "palettes/changeEncoding";
import { decode, detectEncoding } from "utils/encodings";
import helpers from "utils/helpers";
import EditorFile, { AUTO_SAVE } from "./editorFile";
import { promoteSessionPersistence } from "./fileSessionPersistence";
import fileTypeHandler from "./fileTypeHandler";
import recents from "./recents";
import recommendModePlugin from "./recommendModePlugin";
import appSettings from "./settings";

/** Documents opened from other apps that only a plugin handler can show. */
export const EXTERNAL_DOCUMENT_PATTERN =
	/\.(pdf|docx|dotx|xlsx|xls|ods|pptx|ppsx|potx)$/i;

let loadingFileCount = 0;
/** @type {WeakMap<EditorFile, number>} */
const backgroundAutosaveTimers = new WeakMap();

/**
 * Start importing the language a file will open in, while its text is
 * read: the editor asks for it again when it shows the file, and finds it
 * loaded instead of drawing the text without colors until it is.
 */
function preloadLanguageFor(filename) {
	try {
		const pending = getModeForPath(filename)?.getExtension()?.();
		if (typeof pending?.catch === "function") pending.catch(() => {});
	} catch (_) {
		// The editor reports language errors when it applies the file.
	}
}

/**
 * @typedef {object} FileOptions
 * @property {string} text
 * @property {{ row: number, column: number }} cursorPos
 * @property {boolean} render
 * @property {function} onsave
 * @property {string} encoding
 * @property {string} mode
 * @property {string} uri
 * @property {string} paneId
 * @property {boolean} persistInSession
 * @property {AbortSignal} signal Discard an obsolete open before activating its file.
 * @property {boolean} external Receive an Android file intent; report failures to the batch and require document handlers.
 */

/**
 * Opens a editor file
 * @param {String & FileOptions} file
 * @param {FileOptions} options
 */

export default async function openFile(file, options = {}) {
	const { signal } = options;
	if (signal?.aborted) return;
	let releaseTitleLoader;
	try {
		let uri = typeof file === "string" ? file : file.uri;
		if (!uri) return;

		/**@type {EditorFile} */
		const existingFile = editorManager.getFile(uri, "uri");
		const {
			cursorPos,
			render,
			onsave,
			text,
			mode,
			encoding,
			paneId,
			persistInSession,
		} = options;

		if (existingFile) {
			promoteSessionPersistence(existingFile, persistInSession);
			// If file is already opened and new text is provided
			const incomingDoc =
				text != null ? Text.of(String(text).split("\n")) : null;

			// Background update (e.g. replace all in files): change the text of an
			// open, loaded tab without switching to it.
			if (
				render === false &&
				incomingDoc &&
				!paneId &&
				!cursorPos &&
				!encoding &&
				existingFile.loaded &&
				existingFile.session
			) {
				if (onsave) existingFile.onsave = onsave;
				if (!existingFile.session.doc?.eq?.(incomingDoc)) {
					updateInBackground(existingFile, String(text));
				}
				return;
			}

			// If file is already opened
			const targetPane = paneId
				? editorManager.panes?.find((pane) => pane.id === paneId)
				: null;
			if (targetPane) {
				editorManager.moveFileToPane?.(existingFile, targetPane, {
					activate: true,
				});
			} else {
				existingFile.makeActive();
			}

			const { editor } = editorManager;

			if (onsave) {
				existingFile.onsave = onsave;
			}

			if (incomingDoc && !existingFile.session?.doc?.eq?.(incomingDoc)) {
				// let confirmation = true;
				// if (existingFile.isUnsaved) {
				//   const message = strings['reopen file'].replace('{file}', existingFile.filename);
				//   confirmation = await confirm(strings.warning, message);
				// }
				// if (confirmation) {
				// }
				editor.dispatch({
					changes: {
						from: 0,
						to: editor.state.doc.length,
						insert: String(text),
					},
				});
			}

			// Move cursor if requested and different
			try {
				if (cursorPos) {
					const cur = editor.getCursorPosition();
					if (cur.row !== cursorPos.row || cur.column !== cursorPos.column) {
						editor.gotoLine(cursorPos.row, cursorPos.column);
					}
				}
			} catch (error) {
				console.warn(
					`Failed to move cursor for ${existingFile.filename || existingFile.uri}`,
					error,
				);
			}

			if (encoding && existingFile.encoding !== encoding) {
				reopenWithNewEncoding(encoding);
			}
			return;
		}

		releaseTitleLoader = acquireTitleLoader(signal);
		const settings = appSettings.value;
		const fs = fsOperation(uri);
		const fileInfo = await fs.stat();
		if (signal?.aborted) return;
		const name = fileInfo.name || file.filename || uri;
		const readOnly = fileInfo.canWrite === false;
		if (text == null) preloadLanguageFor(name);
		const createEditor = (isUnsaved, text, detectedEncoding) => {
			if (signal?.aborted) return;
			new EditorFile(name, {
				uri,
				text,
				cursorPos,
				isUnsaved,
				render,
				onsave,
				readOnly,
				encoding: detectedEncoding || encoding,
				SAFMode: mode,
				savedMtime: helpers.getStatMtime(fileInfo),
				diskMtime: helpers.getStatMtime(fileInfo),
				paneId,
				persistInSession,
			});
		};

		// Check for registered file handlers
		const customHandler = fileTypeHandler.getFileHandler(name);
		const needsDocumentHandler =
			options.external && EXTERNAL_DOCUMENT_PATTERN.test(name);
		if (needsDocumentHandler && !customHandler) {
			throw Object.assign(new Error("Document handler unavailable"), {
				code: "DOCUMENT_HANDLER_UNAVAILABLE",
				filename: name,
			});
		}
		if (customHandler) {
			try {
				await customHandler.handleFile({
					name,
					uri,
					stats: fileInfo,
					readOnly,
					options: {
						cursorPos,
						render,
						onsave,
						encoding,
						mode,
						createEditor,
						signal,
					},
				});
				return;
			} catch (error) {
				if (signal?.aborted) return;
				console.error(`File handler '${customHandler.id}' failed:`, error);
				if (options.external) {
					throw Object.assign(
						new Error("Document handler failed", { cause: error }),
						{
							filename: name,
						},
					);
				}
				// Continue with default handling if custom handler fails
			}
		}

		if (text != null) {
			// If file is not opened and has unsaved text (may be "" after a replace)
			createEditor(true, text);
			return;
		}

		const videoRegex = /\.(mp4|webm|ogg|mov|avi|wmv|flv|mkv|3gp)$/i;
		const imageRegex = /\.(jpe?g|png|gif|webp|bmp|ico|avif|apng|tiff?)$/i;
		const audioRegex = /\.(mp3|wav|ogg|m4a|aac|wma|flac|opus|3gp|mid|midi)$/i;

		if (videoRegex.test(name)) {
			const objectUrl = await fileToDataUrl(uri);
			if (signal?.aborted) {
				URL.revokeObjectURL(objectUrl);
				return;
			}
			const videoContainer = (
				<div
					style={{
						width: "100%",
						height: "100%",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				></div>
			);

			const videoEl = (
				<video
					src={objectUrl}
					controls
					style={{
						maxWidth: "100%",
						maxHeight: "100%",
					}}
				></video>
			);

			videoContainer.append(videoEl);

			new EditorFile(name, {
				uri,
				type: "video",
				tabIcon: "file file_type_video",
				content: videoContainer,
				render: true,
				hideQuickTools: true,
				paneId,
			});
			return;
		}

		if (imageRegex.test(name)) {
			const objectUrl = await fileToDataUrl(uri);
			if (signal?.aborted) {
				URL.revokeObjectURL(objectUrl);
				return;
			}
			const imageContainer = (
				<div
					className="image-container"
					style={{
						width: "100%",
						height: "100%",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						overflow: "hidden",
						position: "relative",
					}}
				></div>
			);

			const imgEl = (
				<img
					src={objectUrl}
					style={{
						maxWidth: "100%",
						maxHeight: "100%",
						transformOrigin: "center",
						transform: "scale(1) translate(0px, 0px)",
						transition: "none",
						cursor: "move",
					}}
				/>
			);

			let scale = 1;
			let startX = 0;
			let startY = 0;
			let translateX = 0;
			let translateY = 0;
			let lastX = 0;
			let lastY = 0;

			function getBoundaries() {
				const containerRect = imageContainer.getBoundingClientRect();
				const imgRect = imgEl.getBoundingClientRect();

				const maxX =
					(imgRect.width * scale - containerRect.width) / (2 * scale);
				const maxY =
					(imgRect.height * scale - containerRect.height) / (2 * scale);

				return {
					maxX: Math.max(0, maxX),
					maxY: Math.max(0, maxY),
					minX: -Math.max(0, maxX),
					minY: -Math.max(0, maxY),
				};
			}

			function constrainTranslation() {
				const bounds = getBoundaries();
				translateX = Math.min(Math.max(translateX, bounds.minX), bounds.maxX);
				translateY = Math.min(Math.max(translateY, bounds.minY), bounds.maxY);
			}

			// Zoom with mouse wheel
			imageContainer.addEventListener("wheel", (e) => {
				e.preventDefault();
				const delta = e.deltaY > 0 ? -0.1 : 0.1;
				const oldScale = scale;
				scale = Math.max(0.1, Math.min(5, scale + delta));

				// Adjust translation to zoom toward mouse position
				const rect = imgEl.getBoundingClientRect();
				const mouseX = e.clientX - rect.left;
				const mouseY = e.clientY - rect.top;

				const scaleChange = scale / oldScale;
				translateX = mouseX - (mouseX - translateX) * scaleChange;
				translateY = mouseY - (mouseY - translateY) * scaleChange;

				constrainTranslation();
				imgEl.style.transform = `scale(${scale}) translate(${translateX}px, ${translateY}px)`;
			});

			// Pan image with mouse drag or touch
			imageContainer.addEventListener("mousedown", startDrag);
			imageContainer.addEventListener("touchstart", (e) => {
				if (e.touches.length === 1) {
					startDrag(e.touches[0]);
				} else if (e.touches.length === 2) {
					const touch1 = e.touches[0];
					const touch2 = e.touches[1];
					startX = Math.abs(touch1.clientX - touch2.clientX);
					startY = Math.abs(touch1.clientY - touch2.clientY);
				}
			});

			function startDrag(e) {
				lastX = e.clientX;
				lastY = e.clientY;
				document.addEventListener("mousemove", onDrag);
				document.addEventListener("mouseup", stopDrag);
				document.addEventListener("touchmove", onTouchDrag);
				document.addEventListener("touchend", stopDrag);
			}

			function onDrag(e) {
				const deltaX = e.clientX - lastX;
				const deltaY = e.clientY - lastY;
				translateX += deltaX / scale;
				translateY += deltaY / scale;
				lastX = e.clientX;
				lastY = e.clientY;
				constrainTranslation();
				imgEl.style.transform = `scale(${scale}) translate(${translateX}px, ${translateY}px)`;
			}

			function onTouchDrag(e) {
				if (e.touches.length === 1) {
					const touch = e.touches[0];
					const deltaX = touch.clientX - lastX;
					const deltaY = touch.clientY - lastY;
					translateX += deltaX / scale;
					translateY += deltaY / scale;
					lastX = touch.clientX;
					lastY = touch.clientY;
					constrainTranslation();
					imgEl.style.transform = `scale(${scale}) translate(${translateX}px, ${translateY}px)`;
				} else if (e.touches.length === 2) {
					e.preventDefault();
					const touch1 = e.touches[0];
					const touch2 = e.touches[1];
					const currentX = Math.abs(touch1.clientX - touch2.clientX);
					const currentY = Math.abs(touch1.clientY - touch2.clientY);

					const startDist = Math.sqrt(startX * startX + startY * startY);
					const currentDist = Math.sqrt(
						currentX * currentX + currentY * currentY,
					);

					const delta = (currentDist - startDist) / 100;
					scale = Math.max(0.1, Math.min(5, scale + delta));
					constrainTranslation();
					imgEl.style.transform = `scale(${scale}) translate(${translateX}px, ${translateY}px)`;

					startX = currentX;
					startY = currentY;
				}
			}

			function stopDrag() {
				document.removeEventListener("mousemove", onDrag);
				document.removeEventListener("mouseup", stopDrag);
				document.removeEventListener("touchmove", onTouchDrag);
				document.removeEventListener("touchend", stopDrag);
			}

			imageContainer.append(imgEl);

			new EditorFile(name, {
				uri,
				type: "image",
				tabIcon: "file file_type_image",
				content: imageContainer,
				render: true,
				hideQuickTools: true,
				paneId,
			});
			return;
		}

		if (audioRegex.test(name)) {
			const objectUrl = await fileToDataUrl(uri);
			if (signal?.aborted) {
				URL.revokeObjectURL(objectUrl);
				return;
			}
			const audioContainer = (
				<div
					style={{
						width: "100%",
						height: "100%",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				></div>
			);

			const audioPlayer = new AudioPlayer(audioContainer);
			audioPlayer.loadTrack(objectUrl);

			const audioTab = new EditorFile(name, {
				uri,
				type: "audio",
				tabIcon: "file file_type_audio",
				content: audioPlayer.container,
				render: true,
				hideQuickTools: true,
				paneId,
			});
			audioTab.onclose = () => {
				audioPlayer.cleanup();
			};
			return;
		}

		// Files from other apps that fail to open already get a dialog that
		// links to plugins.
		if (
			!options.external &&
			(helpers.isBinary(name) || helpers.isBinary(uri))
		) {
			recommendModePlugin(name);
		}

		// Else open a new file
		// Checks for valid file
		if (fileInfo.length * 0.000001 > settings.maxFileSize) {
			if (options.external)
				throw Object.assign(new Error("File too large"), { filename: name });
			return alert(
				strings.error,
				strings["file too large"].replace(
					"{size}",
					settings.maxFileSize + "MB",
				),
			);
		}

		if (
			options.external &&
			(helpers.isBinary(name) ||
				helpers.isBinary({ name, mime: fileInfo.mime || fileInfo.type }))
		) {
			throw Object.assign(new Error("Unsupported file"), { filename: name });
		}
		if (helpers.isBinary(uri)) {
			const confirmation = await confirm(strings.info, strings["binary file"]);
			if (!confirmation || signal?.aborted) return;
		}

		const binData = await fs.readFile();
		if (signal?.aborted) return;

		// Determine encoding: if explicit provided use it, otherwise
		// if settings.defaultFileEncoding === 'auto' then detect; else use the default as-is
		let detectedEncoding = file.encoding || encoding;
		if (!detectedEncoding) {
			const defaultSetting = appSettings.value.defaultFileEncoding;
			if (defaultSetting === "auto") {
				try {
					detectedEncoding = await detectEncoding(binData);
					if (detectedEncoding === "auto") detectedEncoding = "UTF-8";
				} catch (error) {
					console.warn("Encoding detection failed, using UTF-8:", error);
					detectedEncoding = "UTF-8";
				}
			} else {
				detectedEncoding = defaultSetting || "UTF-8";
			}
		}

		if (signal?.aborted) return;
		const fileContent = await decode(binData, detectedEncoding);
		if (signal?.aborted) return;

		createEditor(false, fileContent, detectedEncoding);
		if (mode !== "single") recents.addFile(uri);
		return;
	} catch (error) {
		if (options.external && !signal?.aborted) throw error;
		if (!signal?.aborted) console.error(error);
	} finally {
		releaseTitleLoader?.();
	}
}

/**
 * Replace the text of an open tab without switching to it.
 * @param {EditorFile} file
 * @param {string} text
 */
function updateInBackground(file, text) {
	// Shown in a pane (maybe not the focused one): edit that pane's live view.
	// Its update listener syncs file.session and schedules autosave. Writing
	// only file.session here would be undone when the pane is focused again.
	const pane = editorManager.panes?.find(
		(item) => item.editor && item.activeFile?.id === file.id,
	);
	if (pane) {
		pane.editor.dispatch({
			changes: { from: 0, to: pane.editor.state.doc.length, insert: text },
		});
		return;
	}

	// Hidden tab: no view listener runs, so schedule autosave here.
	file.session.setValue(text);
	scheduleBackgroundAutosave(file);
}

/** @param {EditorFile} file */
function scheduleBackgroundAutosave(file) {
	const { autosave } = appSettings.value;
	if (!autosave || !file.uri) return;
	clearTimeout(backgroundAutosaveTimers.get(file));
	const timer = setTimeout(() => {
		backgroundAutosaveTimers.delete(file);
		// Skip tabs closed meanwhile, or already saved.
		if (!file.isUnsaved || !editorManager.getFile(file.id, "id")) return;
		file.save(AUTO_SAVE)?.catch?.((error) => {
			console.warn(`Failed to autosave ${file.filename || file.uri}`, error);
		});
	}, autosave);
	backgroundAutosaveTimers.set(file, timer);
}

/** Keep the shared indicator visible while any file open still needs it. */
function acquireTitleLoader(signal) {
	if (loadingFileCount++ === 0) loader.showTitleLoader();
	let released = false;
	const release = () => {
		// An aborted filesystem call may settle much later. Release immediately
		// on abort, and make its eventual finally block a no-op.
		if (released) return;
		released = true;
		signal?.removeEventListener("abort", release);
		if (--loadingFileCount === 0) loader.removeTitleLoader();
	};
	signal?.addEventListener("abort", release, { once: true });
	return release;
}

/**
 * Converts file to data url
 * @param {string} file file url
 */
async function fileToDataUrl(file) {
	const fs = fsOperation(file);
	const fileInfo = await fs.stat();
	const binData = await fs.readFile();
	return URL.createObjectURL(new Blob([binData], { type: fileInfo.mime }));
}
