import files, { Tree } from "lib/fileList";
import { addedFolder } from "lib/openFolder";
import helpers from "utils/helpers";
import {
	armSearchWatchdog,
	cancelNativeJob,
	createNativeJobId,
	createSearchWorker,
	getOpenFileOverlays,
	SEARCH_TIMEOUT_MESSAGE,
	startNativeSearch,
	supportsNativeSearch,
} from "./searchEngines";

const FILE_EDIT_DEBOUNCE_MS = 250;
const PUSH_CHUNK_SIZE = 10000;

/**
 * @typedef {object} IncrementalSearchHost
 * @property {() => boolean} canRun Whether results exist for an active query.
 * @property {() => boolean} isSearching Whether a full search is running.
 * @property {() => number} getSearchVersion
 * @property {() => ({search: string, options: object, regex: RegExp} | null)} getQuery
 * @property {(uri: string) => import('lib/fileList').Tree | undefined} findSearchedFile
 * @property {() => boolean} getUseIndex
 * @property {(worker: Worker, id: number, uri: string, isCurrent: () => boolean) => Promise<void>} answerFileRequest
 * @property {() => string} getError
 * @property {(message: string) => void} setError
 * @property {(files: import('lib/fileList').Tree[], results: Map<string, object>) => void} applyResults
 */

/**
 * Re-searches only edited files and hands their results to the host.
 * Native files use the native engine so its per-file match limit still applies.
 * @param {IncrementalSearchHost} host
 */
export default function createIncrementalSearch(host) {
	const pendingUris = new Set();
	let activeUris = new Set();
	let debounceTimer = 0;
	let activeWorker = null;
	let nativeJobId = null;
	let runVersion = 0;
	let reportedError = "";

	return { schedule, cancel, resume };

	function schedule(uri) {
		if (!host.canRun() || helpers.isBinary(uri)) return;
		pendingUris.add(uri);
		if (activeWorker || nativeJobId) {
			for (const activeUri of activeUris) pendingUris.add(activeUri);
			stopActiveRun();
		}
		clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => {
			debounceTimer = 0;
			run();
		}, FILE_EDIT_DEBOUNCE_MS);
	}

	function cancel() {
		clearTimeout(debounceTimer);
		debounceTimer = 0;
		pendingUris.clear();
		stopActiveRun();
	}

	function resume() {
		if (pendingUris.size && !debounceTimer) run();
	}

	function stopActiveRun() {
		runVersion += 1;
		activeUris.clear();
		terminateWorker();
		cancelNativeJob(nativeJobId);
		nativeJobId = null;
	}

	function terminateWorker() {
		if (!activeWorker) return;
		clearTimeout(activeWorker.searchWatchdog);
		activeWorker.terminate();
		activeWorker = null;
	}

	function run() {
		if (!host.canRun()) {
			pendingUris.clear();
			return;
		}
		if (host.isSearching()) return;

		const uris = [...pendingUris];
		pendingUris.clear();
		const query = host.getQuery();
		if (!query) return;

		const targetFiles = uris.map(resolveFile).filter(Boolean);
		if (!targetFiles.length) return;

		const searchVersion = host.getSearchVersion();
		const version = ++runVersion;
		const isCurrent = () =>
			searchVersion === host.getSearchVersion() && version === runVersion;
		const collected = new Map();
		const completedFiles = [];
		const nativeFiles = targetFiles.filter((file) =>
			supportsNativeSearch(file.url),
		);
		const workerFiles = targetFiles.filter(
			(file) => !supportsNativeSearch(file.url),
		);
		let remainingTasks =
			(nativeFiles.length ? 1 : 0) + (workerFiles.length ? 1 : 0);
		let failed = false;
		activeUris = new Set(targetFiles.map((file) => file.url));

		if (nativeFiles.length) {
			searchWithNative(nativeFiles, query, isCurrent, collected, finishTask);
		}
		if (workerFiles.length) {
			searchWithWorker(workerFiles, query, isCurrent, collected, finishTask);
		}

		function finishTask(filesDone, error) {
			if (!isCurrent()) return;
			if (error) {
				failed = true;
				reportError(error);
			} else {
				completedFiles.push(...filesDone);
			}
			remainingTasks -= 1;
			if (remainingTasks > 0) return;

			activeUris.clear();
			if (!failed) clearReportedError();
			if (host.canRun() && completedFiles.length) {
				host.applyResults(completedFiles, collected);
			}
			resume();
		}
	}

	function searchWithNative(
		nativeFiles,
		{ search, options },
		isCurrent,
		collected,
		finishTask,
	) {
		const id = createNativeJobId("search-inc");
		const isJobCurrent = () => isCurrent() && nativeJobId === id;
		nativeJobId = id;
		startNativeSearch(
			{
				id,
				mode: "search",
				files: nativeFiles,
				search,
				options,
				overlays: getOpenFileOverlays(
					new Set(nativeFiles.map((file) => file.url)),
				),
				useIndex: host.getUseIndex(),
			},
			(event) => {
				if (!isJobCurrent()) return;
				switch (event.type || event.action) {
					case "search-result":
						collectResult(collected, event.data);
						break;
					case "search-results":
						for (const item of event.data || []) {
							collectResult(collected, item);
						}
						break;
					case "done-searching":
						nativeJobId = null;
						finishTask(nativeFiles);
						break;
					case "error":
						console.error(event.error);
						nativeJobId = null;
						finishTask([], event.error || "Native search failed");
						break;
					default:
						break;
				}
			},
			(error) => {
				if (!isJobCurrent()) return;
				console.error(error);
				nativeJobId = null;
				finishTask([], error?.message || String(error));
			},
		);
	}

	function searchWithWorker(
		workerFiles,
		{ regex, options },
		isCurrent,
		collected,
		finishTask,
	) {
		const worker = createSearchWorker();
		const isWorkerCurrent = () => isCurrent() && activeWorker === worker;
		activeWorker = worker;

		worker.onmessage = async (e) => {
			if (!isWorkerCurrent()) return;
			const { action, error, data, id } = e.data;
			if (error) {
				window.log("error", error);
				console.error(error);
				return;
			}

			switch (action) {
				case "processing":
					armSearchWatchdog(worker, () => {
						if (!isWorkerCurrent()) return;
						terminateWorker();
						finishTask([], SEARCH_TIMEOUT_MESSAGE);
					});
					break;
				case "processed":
					clearTimeout(worker.searchWatchdog);
					break;
				case "get-file":
					await host.answerFileRequest(worker, id, data, isWorkerCurrent);
					break;
				case "search-result":
					clearTimeout(worker.searchWatchdog);
					collectResult(collected, data);
					worker.postMessage({ action: "result-ack", id });
					break;
				case "done-searching":
					terminateWorker();
					finishTask(workerFiles);
					break;
				default:
					break;
			}
		};

		worker.onerror = (e) => {
			console.error(e);
			if (!isWorkerCurrent()) return;
			terminateWorker();
			finishTask([], e.message || "Search worker failed");
		};

		worker.postMessage({
			action: "search-files",
			data: {
				files: workerFiles.map((file) => file.toJSON()),
				search: regex,
				options,
			},
		});
	}

	function resolveFile(uri) {
		if (!uri || helpers.isBinary(uri)) return null;
		const listedFile = files(uri);
		if (listedFile && !listedFile.children) return listedFile;

		const searchedFile = host.findSearchedFile(uri);
		if (searchedFile) return searchedFile;

		const editorFile = editorManager.getFile(uri, "uri");
		if (!editorFile) return null;

		return Tree.fromJSON({
			name: editorFile.name,
			url: editorFile.uri,
			path: getWorkspaceRelativePath(uri),
			isDirectory: false,
		});
	}

	function reportError(message) {
		reportedError = message;
		host.setError(message);
	}

	function clearReportedError() {
		if (reportedError && host.getError() === reportedError) host.setError("");
		reportedError = "";
	}
}

export function pushInChunks(target, items) {
	for (let i = 0; i < items.length; i += PUSH_CHUNK_SIZE) {
		target.push(...items.slice(i, i + PUSH_CHUNK_SIZE));
	}
}

function collectResult(collected, data) {
	if (!data?.file) return;
	const { file, matches = [], limited = false } = data;
	const existing = collected.get(file.url);
	if (existing) {
		pushInChunks(existing.matches, matches);
		existing.limited = existing.limited || Boolean(limited);
		return;
	}
	collected.set(file.url, {
		file,
		matches: [...matches],
		limited: Boolean(limited),
	});
}

function getWorkspaceRelativePath(uri) {
	for (const folder of addedFolder) {
		if (!folder?.url) continue;
		const prefix = folder.url.endsWith("/") ? folder.url : `${folder.url}/`;
		if (uri.startsWith(prefix)) {
			const relative = uri.slice(prefix.length);
			return folder.title ? `${folder.title}/${relative}` : relative;
		}
	}
	return undefined;
}
