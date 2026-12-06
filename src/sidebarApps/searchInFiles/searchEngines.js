import { getDocText } from "cm/editorUtils";
import fileIndex from "lib/fileIndex";
import settings from "lib/settings";

const SEARCH_WATCHDOG_MS = 2000;

export const SEARCH_TIMEOUT_MESSAGE =
	"Search timed out; simplify the expression";

export function supportsNativeSearch(url = "") {
	return (
		fileIndex.supports(url) &&
		typeof sdcard !== "undefined" &&
		typeof sdcard.workspaceSearch === "function" &&
		(/^file:/.test(url) || /^content:/.test(url))
	);
}

export function getSearchEditorDocument(file) {
	const document = file?.session?.doc;
	if (!document) return null;
	if (file.loaded) return document;

	// Remote files can expose non-empty unsaved recovery text while their source
	// is still loading. An inactive restored tab instead has an empty placeholder.
	if (file.loading && file.isUnsaved && document.length > 0) return document;
	return null;
}

export function getOpenFileOverlays(targetUrls = null) {
	const overlays = {};
	editorManager.files.forEach((file) => {
		if (!file.uri || !supportsNativeSearch(file.uri)) return;
		if (targetUrls && !targetUrls.has(file.uri)) return;
		const editorDocument = getSearchEditorDocument(file);
		if (!editorDocument) return;
		try {
			overlays[file.uri] = getDocText(editorDocument);
		} catch {
			// ignore invalid editor docs
		}
	});
	return overlays;
}

export function createNativeJobId(prefix) {
	return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Starts a native workspace search job. Events for other jobs are dropped.
 * @param {object} request
 * @param {string} request.id
 * @param {import('lib/fileList').Tree[]} request.files
 * @param {(event: object) => void} onEvent
 * @param {(error: Error) => void} onError
 */
export function startNativeSearch(request, onEvent, onError) {
	const { id } = request;
	sdcard.workspaceSearch(
		{
			roots: [],
			...request,
			files: request.files.map((file) => file.toJSON()),
			defaultEncoding: settings.value.defaultFileEncoding,
			batchResults: true,
		},
		(event) => {
			if (event?.id === id) return onEvent(event);
		},
		onError,
	);
}

export function cancelNativeJob(id) {
	if (!id || typeof sdcard === "undefined") return;
	try {
		sdcard.workspaceCancel(id);
	} catch {
		// ignore cancellation failures
	}
}

export function createSearchWorker() {
	return new Worker("build/searchInFilesWorker.js");
}

export function armSearchWatchdog(worker, onTimeout) {
	clearTimeout(worker.searchWatchdog);
	worker.searchWatchdog = setTimeout(onTimeout, SEARCH_WATCHDOG_MS);
}
