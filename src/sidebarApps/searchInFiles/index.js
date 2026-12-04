import "./styles.scss";
import fsOperation from "fileSystem";
import autosize from "autosize";
import { getDocText } from "cm/editorUtils";
import Checkbox from "components/checkbox";
import Sidebar, { preventSlide } from "components/sidebar";
import escapeStringRegexp from "escape-string-regexp";
import Reactive from "html-tag-js/reactive";
import Ref from "html-tag-js/ref";
import fileIndex from "lib/fileIndex";
import files, { Tree, whenReady as waitForFileList } from "lib/fileList";
import openFile from "lib/openFile";
import { addedFolder } from "lib/openFolder";
import settings from "lib/settings";
import helpers from "utils/helpers";
import { createSearchResultView } from "./cmResultView";
import navigateToResult from "./navigateToResult";

// Local highlight sources
const words = [];
const fileNames = [];
const MAX_HL_WORDS = 400; // cap to avoid massive regex in result view

const workers = [];
const results = [];
const filesSearched = [];
const filesReplaced = [];

const $container = Ref();
const $regExp = Ref();
const $search = Ref();
const $replace = Ref();
const $exclude = Ref();
const $include = Ref();
const $wholeWord = Ref();
const $caseSensitive = Ref();
const $useIndex = Ref();
const $btnReplaceAll = Ref();
const $resultOverview = Ref();
const $resultHeader = Ref();
const $error = Reactive();
const $progress = Reactive();
const $indexStatus = Reactive("");

const FILE_LIST_WAIT_TIMEOUT = 250;
const FILE_LIST_MAX_WAIT = 5000;
const FILE_EDIT_DEBOUNCE_MS = 250;
const ROW_SPLICE_CHUNK_SIZE = 10000;
let pendingDiscoveryVersion = null;
const SEARCH_WORKER_COUNT = 1;

const resultOverview = {
	filesCount: 0,
	matchesCount: 0,
	reset() {
		this.filesCount = 0;
		this.matchesCount = 0;
		$resultOverview.innerHTML = searchResultText(0, 0);
		$resultOverview.classList.remove("error");
	},
};

const CASE_SENSITIVE = "search-in-files-case-sensitive";
const WHOLE_WORD = "search-in-files-whole-word";
const REG_EXP = "search-in-files-reg-exp";
const EXCLUDE = "search-in-files-exclude";
const INCLUDE = "search-in-files-include";
const USE_INDEX = "search-in-files-use-native-index";

const store = {
	get caseSensitive() {
		return localStorage.getItem(CASE_SENSITIVE) === "true";
	},
	set caseSensitive(value) {
		localStorage.setItem(CASE_SENSITIVE, value);
	},
	get wholeWord() {
		return localStorage.getItem(WHOLE_WORD) === "true";
	},
	set wholeWord(value) {
		return localStorage.setItem(WHOLE_WORD, value);
	},
	get regExp() {
		return localStorage.getItem(REG_EXP) === "true";
	},
	set regExp(value) {
		return localStorage.setItem(REG_EXP, value);
	},
	get exclude() {
		return localStorage.getItem(EXCLUDE);
	},
	set exclude(value) {
		return localStorage.setItem(EXCLUDE, value);
	},
	get include() {
		return localStorage.getItem(INCLUDE);
	},
	set include(value) {
		return localStorage.setItem(INCLUDE, value);
	},
	get useIndex() {
		return localStorage.getItem(USE_INDEX) === "true";
	},
	set useIndex(value) {
		localStorage.setItem(USE_INDEX, value);
	},
};

const debounceSearch = helpers.debounce(searchAll, 500);

let showReplace = false;
let showExtras = !!(store.exclude || store.include);
let useIncludeAndExclude = showExtras;
const $headerEl = Ref();
let searchResult = null; // CM6 wrapper from createSearchResultView
let currentSearchRegex = null;
let resultScrollTop = 0;
let resultScrollLeft = 0;
let resultScrollRestoreFrame = 0;
let replacing = false;
let newFiles = 0;
let searching = false;
let searchVersion = 0;
let pendingResultText = "";
let pendingResultFlush = 0;
let nativeResultQueue = [];
let nativeResultCursor = 0;
let nativeResultFrame = 0;
let pendingNativeSearchFinishVersion = null;
let nativeSearchId = null;
let activeSearchTasks = 0;
let activeReplaceTasks = 0;
let editedFileSearchTimer = 0;
const pendingEditedFiles = new Set();
let activeIncrementalFiles = new Set();
let incrementalWorker = null;
let incrementalNativeSearchId = null;
let incrementalSearchVersion = 0;

addEventListener($regExp, "change", onInput);
addEventListener($wholeWord, "change", onInput);
addEventListener($caseSensitive, "change", onInput);
addEventListener($useIndex, "change", onInput);
addEventListener($search, "input", onInput);
addEventListener($include, "input", onInput);
addEventListener($exclude, "input", onInput);
addEventListener($btnReplaceAll, "click", replaceAll);

files.on("push-file", () => {
	if (!searching) return;
	$error.value = strings["missed files"].replace("{count}", ++newFiles);
});

$container.onref = ($el) => {
	searchResult = createSearchResultView($el, {
		onLineClick: onCursorChange,
		getWords: () => words,
		getFileInfo: (line) => fileNames[results[line]?.file],
		getRegex: () => currentSearchRegex,
	});
	searchResult.view.scrollDOM?.addEventListener(
		"scroll",
		rememberResultScroll,
		{
			passive: true,
		},
	);
	restoreResultScroll();
	$container.style.lineHeight = "1.5";
};

preventSlide((target) => {
	return $container.el?.contains(target);
});

function toggleReplace() {
	showReplace = !showReplace;
	$headerEl.el.classList.toggle("show-replace", showReplace);
	const $btn = $headerEl.el.querySelector(".actions button:first-child");
	if ($btn) $btn.classList.toggle("active", showReplace);
}

function toggleExtras() {
	showExtras = !showExtras;
	$headerEl.el.classList.toggle("show-extras", showExtras);
	const $btn = $headerEl.el.querySelector(".actions button:last-child");
	if ($btn) $btn.classList.toggle("active", showExtras);
	useIncludeAndExclude = showExtras;
	if ($exclude.el?.value || $include.el?.value) {
		onInput();
	}
}

export default [
	"search",
	"searchInFiles",
	strings["search in files"],
	(/**@type {HTMLElement} */ el) => {
		el.classList.add("search-in-files");
		Sidebar.on("show", restoreResultScroll);

		el.content = (
			<>
				<div
					ref={$headerEl}
					className={`header${showReplace ? " show-replace" : ""}${showExtras ? " show-extras" : ""}`}
				>
					<div className="title-container">
						<span className="title-text">{strings["search in files"]}</span>
						<div className="actions">
							<button
								type="button"
								className={`icon-button${showReplace ? " active" : ""}`}
								onclick={toggleReplace}
								title={strings["replace"]}
							>
								<span className="icon replace_all" />
							</button>
							<button
								type="button"
								className={`icon-button${showExtras ? " active" : ""}`}
								onclick={toggleExtras}
								title={`${strings["exclude files"]} / ${strings["include files"]}`}
							>
								<span className="icon tune" />
							</button>
						</div>
					</div>

					<div className="options">
						<Checkbox
							checked={store.caseSensitive}
							size="10px"
							text="aA"
							ref={$caseSensitive}
							title={strings["case sensitive"]}
						/>
						<Checkbox
							checked={store.wholeWord}
							size="10px"
							text="a-z"
							ref={$wholeWord}
							title={strings["whole word"]}
						/>
						<Checkbox
							checked={store.regExp}
							size="10px"
							text=".*"
							ref={$regExp}
							title={strings["regular expression"]}
						/>
						<Checkbox
							checked={store.useIndex}
							size="10px"
							text="IDX"
							ref={$useIndex}
							title={strings["use native index"]}
							description={strings["use native index hint"]}
						/>
					</div>

					<div className="search-row">
						<Textarea
							ref={$search}
							type="search"
							name="search"
							placeholder={strings["search"]}
						/>
					</div>

					<div className="replace-row">
						<Textarea
							ref={$replace}
							type="search"
							name="replace"
							placeholder={strings["replace"]}
						/>
						<button
							ref={$btnReplaceAll}
							className="icon replace_all"
							title={strings["replace"]}
						></button>
					</div>

					<div className="extras-row">
						<input
							value={store.exclude}
							ref={$exclude}
							type="search"
							name="exclude"
							placeholder={strings["exclude files"]}
						/>
						<input
							value={store.include}
							ref={$include}
							type="search"
							name="include"
							placeholder={strings["include files"]}
						/>
					</div>
				</div>
				<div ref={$resultHeader} className="search-result-header idle">
					<span ref={$resultOverview} innerHTML={searchResultText(0, 0)}></span>{" "}
					({$progress}%)
				</div>
				<div className="index-status">{$indexStatus}</div>
				<div className="error">{$error}</div>
				<div
					ref={$container}
					className="search-in-file-editor editor-container"
				></div>
			</>
		);
		return () => Sidebar.off("show", restoreResultScroll);
	},
	false, // show as first item
	() => {},
];

/**
 * Worker message handler
 * @param {Event} e
 */
async function onWorkerMessage(e) {
	const { action, error, data, id } = e.data;
	const version = e.target.searchVersion;
	if (version !== searchVersion) return;
	if (error) {
		window.log("error", error);
		console.error(error);
		return;
	}

	switch (action) {
		case "processing":
			clearTimeout(e.target.searchWatchdog);
			e.target.searchWatchdog = setTimeout(() => {
				if (version !== searchVersion) return;
				$error.value = "Search timed out; simplify the expression";
				terminateWorker(false);
				if (replacing) finishReplaceTask(version);
				else finishSearchTask(version);
			}, 2000);
			break;
		case "processed":
			clearTimeout(e.target.searchWatchdog);
			break;
		case "get-file": {
			const versionAtRequest = version;
			await handleWorkerGetFile(
				e.target,
				id,
				data,
				() => versionAtRequest === searchVersion,
			);
			break;
		}

		case "search-result": {
			clearTimeout(e.target.searchWatchdog);
			appendSearchResult(data);
			e.target.postMessage({ action: "result-ack", id });
			break;
		}

		case "replace-result": {
			const { file, text } = data;
			filesReplaced.push(file);
			openFile(file.url, {
				render: filesSearched.length === filesReplaced.length,
				text,
			});
			break;
		}

		case "done-replacing": {
			e.target.doneReplacing = true;

			terminateWorker(false);
			await finishReplaceTask(version);
			break;
		}

		case "done-searching": {
			e.target.doneSearching = true;

			if (workers.find((worker) => worker.started && !worker.doneSearching)) {
				break;
			}

			terminateWorker(false);
			await finishSearchTask(version);
			break;
		}

		case "progress": {
			e.target.progress = data;
			const startedWorkers = workers.filter((worker) => worker.started);
			const progress = Math.round(
				startedWorkers.reduce((acc, { progress = 0 }) => acc + progress, 0) /
					startedWorkers.length,
			);
			$progress.value = Math.min(progress, 99);
			break;
		}

		default:
			break;
	}
}

function appendSearchResult(data) {
	const { file, matches, limited } = data;
	const hasResults = results.length > 0;
	if (!matches.length) return;
	let index = filesSearched.findIndex((item) => item.url === file.url);
	if (index < 0) {
		index = filesSearched.length;
		filesSearched.push(Tree.fromJSON(file));
		if (filesSearched.length === 1) searchResult.setValue("");
		resultOverview.filesCount += 1;
		fileNames.push({ name: file.name, path: file.path, count: 0 });
	}
	fileNames[index].count += matches.length;
	resultOverview.matchesCount += matches.length;
	updateResultOverview();
	const continuation =
		results.length && results[results.length - 1].file === index;
	const { displayRows, rows } = buildFileResultRows(
		index,
		matches,
		limited,
		continuation,
	);
	results.push(...rows);
	const text = formatSearchResultText(file, displayRows, limited, continuation);
	appendSearchResultText(`${hasResults ? "\n" : ""}${text}`);
}

function enqueueNativeSearchResults(batch, version) {
	if (!Array.isArray(batch) || version !== searchVersion) return;
	nativeResultQueue.push(...batch);
	scheduleNativeResultDrain(version);
}

function scheduleNativeResultDrain(version) {
	if (nativeResultFrame) return;
	const schedule =
		window.requestAnimationFrame || ((callback) => setTimeout(callback, 16));
	nativeResultFrame = schedule(() => drainNativeSearchResults(version));
}

function drainNativeSearchResults(version) {
	nativeResultFrame = 0;
	if (version !== searchVersion) {
		clearNativeResultQueue();
		return;
	}

	const start = performance.now();
	let processed = 0;
	while (
		nativeResultCursor < nativeResultQueue.length &&
		processed < 4 &&
		performance.now() - start < 8
	) {
		appendSearchResult(nativeResultQueue[nativeResultCursor++]);
		processed += 1;
	}

	if (nativeResultCursor < nativeResultQueue.length) {
		scheduleNativeResultDrain(version);
		return;
	}

	nativeResultQueue = [];
	nativeResultCursor = 0;
	if (pendingNativeSearchFinishVersion === version) {
		pendingNativeSearchFinishVersion = null;
		void finishSearchTask(version);
	}
}

function clearNativeResultQueue() {
	if (nativeResultFrame) {
		const cancel = window.cancelAnimationFrame || clearTimeout;
		cancel(nativeResultFrame);
	}
	nativeResultFrame = 0;
	nativeResultQueue = [];
	nativeResultCursor = 0;
	pendingNativeSearchFinishVersion = null;
}

function groupMatchesForDisplay(matches) {
	const rows = [];
	const seen = new Set();
	for (const result of matches) {
		const row = result.position?.start?.row ?? -1;
		const preview = String(
			result.line || result.text || result.renderText || result.match || "",
		).trim();
		const key = `${row}\n${preview}`;
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({ result, preview });
	}
	return rows;
}

function formatSearchResultText(
	file,
	displayRows,
	limited,
	continuation = false,
) {
	const lines = continuation ? [] : [file.name];
	for (const { result, preview } of displayRows) {
		const row = result.position?.start?.row;
		const lineNumber = Number.isInteger(row) ? `${row + 1}: ` : "";
		lines.push(`\t${lineNumber}${preview}`);
	}
	if (limited) {
		lines.push("\t... result limit reached for this file");
	}
	return lines.join("\n");
}

function updateResultOverview() {
	$resultOverview.innerHTML = searchResultText(
		resultOverview.filesCount,
		resultOverview.matchesCount,
	);
}

function buildFileResultRows(
	fileIndex,
	matches,
	limited,
	continuation = false,
) {
	const displayRows = groupMatchesForDisplay(matches);
	const rows = [];
	if (!continuation) {
		rows.push({ file: fileIndex, match: null, position: null });
	}
	for (const result of matches) {
		result.file = fileIndex;
		if (words.length < MAX_HL_WORDS) {
			const token = escapeStringRegexp(result.renderText);
			if (!words.includes(token)) words.push(token);
		}
	}
	for (const { result } of displayRows) rows.push(result);
	if (limited) {
		rows.push({ file: fileIndex, match: null, position: null, notice: true });
	}
	return { displayRows, rows };
}

async function finishSearchTask(version = searchVersion) {
	if (version !== searchVersion) return;
	activeSearchTasks = Math.max(0, activeSearchTasks - 1);
	if (activeSearchTasks > 0) return;

	const showAd = results.length > 100;
	if (showAd) {
		await helpers.showInterstitialIfReady();
		if (version !== searchVersion) return;
	}

	if (!results.length) {
		searchResult.setGhostText(strings["no result"], { row: 0, column: 0 });
	}

	$progress.value = 100;
	searching = false;
	nativeSearchId = null;
	$indexStatus.value = "";
	if (pendingEditedFiles.size && !editedFileSearchTimer) {
		void runIncrementalSearch();
	}
}

async function finishReplaceTask(version = searchVersion) {
	if (version !== searchVersion) return;
	activeReplaceTasks = Math.max(0, activeReplaceTasks - 1);
	if (activeReplaceTasks > 0) return;
	await helpers.showInterstitialIfReady();
	if (version !== searchVersion) return;
	replacing = false;
	nativeSearchId = null;
	$indexStatus.value = "";
}

/**
 * On input event handler
 * @param {InputEvent} e
 */

function onInput(e) {
	if (!searchResult || replacing) return;

	const { target } = e || {};

	if (target === $caseSensitive.el) {
		store.caseSensitive = $caseSensitive.el.checked;
	}

	if (target === $wholeWord.el) {
		store.wholeWord = $wholeWord.el.checked;
	}

	if (target === $regExp.el) {
		store.regExp = $regExp.el.checked;
	}

	if (target === $useIndex.el) {
		store.useIndex = $useIndex.el.checked;
	}

	if (target === $exclude.el) {
		store.exclude = $exclude.el.value;
	}

	if (target === $include.el) {
		store.include = $include.el.value;
	}

	terminateWorker();
	cancelNativeSearch();
	cancelIncrementalSearch();
	$indexStatus.value = "";
	searchVersion += 1;
	searching = false;
	activeSearchTasks = 0;
	activeReplaceTasks = 0;
	newFiles = 0;
	$error.value = "";
	results.length = 0;
	words.length = 0;
	fileNames.length = 0;
	currentSearchRegex = null;
	$progress.value = 0;
	filesSearched.length = 0;
	resultOverview.reset();
	resetResultScroll();
	clearPendingResultText();
	clearNativeResultQueue();
	searchResult.setValue("");
	removeEvents();
	// Keep the result summary hidden until there is something to search for
	$resultHeader.classList.toggle("idle", !$search.value);
	if (!$search.value) {
		searchResult.removeGhostText();
		return;
	}
	searchResult.setGhostText(strings["searching..."], { row: 0, column: 0 });
	debounceSearch();
}

async function searchAll() {
	const search = $search.value;
	if (!search) {
		searchResult.removeGhostText();
		return;
	}

	const options = getOptions();
	const regex = toRegex(search, options);
	if (!regex) {
		searchResult.removeGhostText();
		return;
	}

	const version = searchVersion;
	await waitForFileListIfReady(version);
	if (version !== searchVersion) return;

	addEvents();
	const allFiles = files().filter((file) => !helpers.isBinary(file));
	const nativeRoots = addedFolder
		.filter(({ listFiles }) => listFiles)
		.map(({ url }) => url)
		.filter((url) => supportsNativeSearch(url));
	const nativeOpenFiles = [];
	editorManager.files.forEach((file) => {
		if (!file.uri || helpers.isBinary(file.uri)) return;
		if (supportsNativeSearch(file.uri)) {
			nativeOpenFiles.push(new Tree(file.name, file.uri, false));
			return;
		}
		const exists = allFiles.find((f) => f.url === file.uri);
		if (exists) return;

		allFiles.push(new Tree(file.name, file.uri, false));
	});

	const filesToSearch = allFiles;

	if (!filesToSearch.length && !nativeRoots.length && !nativeOpenFiles.length) {
		searchResult.setGhostText(strings["no result"], { row: 0, column: 0 });
		$progress.value = 100;
		return;
	}

	searching = true;
	words.length = 0;
	fileNames.length = 0;
	currentSearchRegex = regex;
	searchResult.setGhostText(strings["searching..."], { row: 0, column: 0 });
	const workerFiles = filesToSearch.filter(
		(file) => !supportsNativeSearch(file.url),
	);
	activeSearchTasks = 0;
	if (nativeRoots.length || nativeOpenFiles.length) {
		activeSearchTasks += 1;
		sendNativeSearch(
			"search",
			nativeOpenFiles,
			search,
			options,
			undefined,
			nativeRoots,
		);
	}
	if (workerFiles.length) {
		activeSearchTasks += 1;
		sendMessage("search-files", workerFiles, regex, options);
	}
}

async function readSearchFileContent(uri) {
	if (helpers.isBinary(uri)) return "";

	const editorFile = editorManager.getFile(uri, "uri");
	const editorDocument = getSearchEditorDocument(editorFile);
	if (editorDocument) {
		try {
			return getDocText(editorDocument);
		} catch (_) {
			return "";
		}
	}

	return fsOperation(uri).readFile(settings.value.defaultFileEncoding);
}

function getSearchEditorDocument(file) {
	const document = file?.session?.doc;
	if (!document) return null;
	if (file.loaded) return document;

	// Remote files can expose non-empty unsaved recovery text while their source
	// is still loading. An inactive restored tab instead has an empty placeholder.
	if (file.loading && file.isUnsaved && document.length > 0) return document;
	return null;
}

function supportsNativeSearch(url = "") {
	return (
		fileIndex.supports(url) &&
		typeof sdcard !== "undefined" &&
		typeof sdcard.workspaceSearch === "function" &&
		(/^file:/.test(url) || /^content:/.test(url))
	);
}

function cancelNativeSearch() {
	if (!nativeSearchId || typeof sdcard === "undefined") return;
	try {
		sdcard.workspaceCancel(nativeSearchId);
	} catch (_) {
		// ignore cancellation failures
	}
	nativeSearchId = null;
}

function sendNativeSearch(
	mode,
	searchFiles,
	search,
	options,
	replace,
	roots = [],
) {
	const id = `search-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	const version = searchVersion;
	nativeSearchId = id;
	sdcard.workspaceSearch(
		{
			id,
			mode,
			files: searchFiles.map((file) => file.toJSON()),
			roots,
			search,
			replace,
			options,
			overlays: getOpenFileOverlays(),
			defaultEncoding: settings.value.defaultFileEncoding,
			useIndex: store.useIndex,
			batchResults: true,
		},
		async (event) => {
			if (
				!event ||
				event.id !== id ||
				version !== searchVersion ||
				nativeSearchId !== id
			)
				return;
			switch (event.type || event.action) {
				case "status":
					$indexStatus.value = event.message || "";
					break;
				case "progress":
					$progress.value = Math.min(event.data || 0, 99);
					break;
				case "search-result":
					appendSearchResult(event.data);
					break;
				case "search-results":
					enqueueNativeSearchResults(event.data, version);
					break;
				case "replace-result":
					filesReplaced.push(event.file);
					openFile(event.file.url, {
						render: filesSearched.length === filesReplaced.length,
						text: event.text,
					});
					break;
				case "done-searching":
					nativeSearchId = null;
					if (
						nativeResultCursor < nativeResultQueue.length ||
						nativeResultFrame
					) {
						pendingNativeSearchFinishVersion = version;
					} else {
						await finishSearchTask(version);
					}
					break;
				case "done-replacing":
					nativeSearchId = null;
					await finishReplaceTask(version);
					break;
				case "error":
					console.error(event.error);
					$error.value = event.error || "Native search failed";
					nativeSearchId = null;
					clearNativeResultQueue();
					await (mode === "replace"
						? finishReplaceTask(version)
						: finishSearchTask(version));
					break;
			}
		},
		async (error) => {
			if (version !== searchVersion || nativeSearchId !== id) return;
			console.error(error);
			$error.value = error?.message || String(error);
			nativeSearchId = null;
			clearNativeResultQueue();
			await (mode === "replace"
				? finishReplaceTask(version)
				: finishSearchTask(version));
		},
	);
}

function getOpenFileOverlays(targetUrls = null) {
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

async function waitForFileListIfReady(version) {
	const ready = waitForFileList();
	pendingDiscoveryVersion = version;
	let result = await withTimeout(ready, FILE_LIST_WAIT_TIMEOUT);
	if (version !== searchVersion) return;
	if (result === TIMEOUT) {
		$indexStatus.value = "Scanning project files...";
		result = await withTimeout(
			ready,
			FILE_LIST_MAX_WAIT - FILE_LIST_WAIT_TIMEOUT,
		);
	}
	if (version !== searchVersion) return;
	$indexStatus.value = "";
	if (result !== TIMEOUT) {
		pendingDiscoveryVersion = null;
		return;
	}
	$error.value =
		"Project scan is still running; search results may be incomplete.";
	void ready.then(() => {
		if (version !== searchVersion) return;
		pendingDiscoveryVersion = null;
		$error.value =
			"Project scan finished; search again to include newly discovered files.";
	});
}

function markIndexDirty(urls) {
	fileIndex.markDirty(urls).catch(() => {});
}

function appendSearchResultText(text) {
	pendingResultText += text;
	if (pendingResultFlush) return;

	const schedule =
		window.requestAnimationFrame || ((callback) => setTimeout(callback, 16));
	pendingResultFlush = schedule(() => {
		searchResult.insert(pendingResultText);
		pendingResultText = "";
		pendingResultFlush = 0;
	});
}

function clearPendingResultText() {
	if (!pendingResultFlush) return;

	const cancel = window.cancelAnimationFrame || clearTimeout;
	cancel(pendingResultFlush);
	pendingResultText = "";
	pendingResultFlush = 0;
}

function flushPendingResultText() {
	if (!pendingResultFlush) return;

	const cancel = window.cancelAnimationFrame || clearTimeout;
	cancel(pendingResultFlush);
	pendingResultFlush = 0;
	if (pendingResultText) {
		searchResult.insert(pendingResultText);
		pendingResultText = "";
	}
}

const TIMEOUT = Symbol("timeout");

function withTimeout(promise, ms) {
	let timer;
	return Promise.race([
		promise,
		new Promise((resolve) => {
			timer = setTimeout(() => resolve(TIMEOUT), ms);
		}),
	]).finally(() => clearTimeout(timer));
}

/**
 * Replaces all occurrences of the search query with the replacement text in the files.
 * Sends a message to the worker threads to perform the replacement.
 */
async function replaceAll() {
	terminateWorker();
	filesReplaced.length = 0;

	const search = $search.value;
	const replace = $replace.value;
	const options = getOptions();
	// An empty replacement is valid: it deletes every match.
	if (!search) return;
	const regex = toRegex(search, options);
	if (!regex) return;

	replacing = true;
	activeReplaceTasks = 0;
	const nativeFiles = filesSearched.filter((file) =>
		supportsNativeSearch(file.url),
	);
	const workerFiles = filesSearched.filter(
		(file) => !supportsNativeSearch(file.url),
	);
	if (nativeFiles.length) {
		activeReplaceTasks += 1;
		sendNativeSearch("replace", nativeFiles, search, options, replace);
	}
	if (workerFiles.length) {
		activeReplaceTasks += 1;
		sendMessage("replace-files", workerFiles, regex, options, replace);
	}
	if (!activeReplaceTasks) replacing = false;
}

/**
 * Sends a message to the worker threads to perform a specific action on a subset of files.
 *
 * @param {string} action - The action to be performed by the worker threads.
 * @param {Array<Tree>} files - The files to be processed.
 * @param {string} search - The search query.
 * @param {object} options - The search options.
 * @param {string} replace - The replacement text (if applicable).
 */
function sendMessage(action, files, search, options, replace) {
	const len = workers.length;
	const limit = Math.ceil(files.length / len);
	for (let i = 0; i < len; i++) {
		const worker = workers[i];
		const offset = i * limit;
		const filesForThisWorker = files
			.slice(offset, offset + limit)
			.map((file) => file.toJSON());
		if (!filesForThisWorker.length) break;
		worker.started = true;
		worker.searchVersion = searchVersion;
		worker.postMessage({
			action: action,
			data: {
				files: filesForThisWorker,
				search,
				replace,
				options,
			},
		});
	}
}

/**
 * Worker error handler
 * @param {Error} e
 */
function onErrorMessage(e) {
	console.error(e);
	if (e.target.searchVersion !== searchVersion) return;
	$error.value = e.message || "Search worker failed";
	terminateWorker(false);
	if (replacing) void finishReplaceTask(searchVersion);
	else void finishSearchTask(searchVersion);
}

/**
 * Terminates the existing Web Workers, if any, and then initializes new ones.
 * Also sets the onmessage and onerror handlers for these workers.
 * @param {boolean} [initializeNewWorkers=true] - Whether to initialize new workers after terminating the existing ones.
 */
function terminateWorker(initializeNewWorkers = true) {
	workers.forEach((worker) => {
		clearTimeout(worker.searchWatchdog);
		worker.terminate();
	});
	workers.length = 0;

	if (!initializeNewWorkers) return;

	const len = SEARCH_WORKER_COUNT;

	for (let i = 0; i < len; i++) {
		const worker = getWorker();
		worker.onmessage = onWorkerMessage;
		worker.onerror = onErrorMessage;
		workers.push(worker);
	}
}

/**
 * Creates and returns a new Web Worker that executes the code in 'searchInFilesWorker.build.js'.
 *
 * @returns {Worker} A new Worker object that runs the code in 'searchInFilesWorker.build.js'.
 */
function getWorker() {
	return new Worker("build/searchInFilesWorker.js");
}

/**
 * @typedef {object} Options
 * @property {boolean} caseSensitive
 * @property {boolean} wholeWord
 * @property {boolean} regExp
 * @property {string} exclude
 * @property {string} include
 */

/**
 * Retrieves the search options currently set in the user interface. This includes
 * search parameters such as 'case sensitive', 'whole word', 'regular expressions',
 * 'exclude' and 'include' depending on whether they are checked or filled in the UI.
 *
 * Note that the 'exclude' and 'include' options are only retrieved when
 * the corresponding UI section is expanded (i.e., `useIncludeAndExclude` is true).
 *
 * @returns {Options}
 */
function getOptions() {
	const exclude = useIncludeAndExclude ? $exclude.el.value.trim() : "";
	const include = useIncludeAndExclude ? $include.el.value.trim() : "";
	const caseSensitive = $caseSensitive.el.checked;
	const wholeWord = $wholeWord.el.checked;
	const regExp = $regExp.el.checked;

	return {
		caseSensitive,
		wholeWord,
		regExp,
		exclude,
		include,
	};
}

/**
 * Binds an event listener to the 'onref' method of the specified element reference.
 *
 * @param {Ref} $ref - The element reference containing the 'onref' method.
 * @param {string} type - The event type to listen for (e.g., 'input', 'change').
 * @param {Function} handler - The event handler function to be executed when the event occurs.
 * @returns {void}
 *
 * @example
 * // Add an input event listener to $search element reference
 * addEventListener($search, 'input', debounceInput);
 */
function addEventListener($ref, type, handler) {
	$ref.onref = ($el) => {
		$el.addEventListener(type, handler);
	};
}

/**
 * Generates a search result text based on the number of files and matches.
 *
 * @param {number} files - The number of files searched.
 * @param {number} matches - The number of matches found.
 * @returns {string} - The search result text.
 */
function searchResultText(files, matches) {
	return strings["search result"]
		.replace("{files}", `<strong>${files}</strong>`)
		.replace("{matches}", `<strong>${matches}</strong>`);
}

/**
 * A function component that returns a div element with the "details" attribute.
 *
 * @param {Object} props - The properties object for the component.
 * @param {Function} props.onexpand - Callback function to be executed when the div expands.
 * @param {Array} children - An array of child elements to be inserted into the div.
 *
 * @returns {HTMLDivElement} A div element with the "details" attribute, and any child elements.
 */

/**
 * Create a textarea element with autosize
 * @param {object} param0
 * @param {string} param0.name
 * @param {string} param0.placeholder
 * @param {Ref} param0.ref
 * @returns {HTMLTextAreaElement}
 */
function Textarea({ name, placeholder, ref }) {
	return autosize(
		<textarea ref={ref} name={name} placeholder={placeholder}></textarea>,
	);
}

/**
 * Converts a search string and options into a regular expression.
 *
 * @param {string} search - The search string.
 * @param {object} options - The search options.
 * @param {boolean} [options.caseSensitive=false] - Whether the search is case-sensitive.
 * @param {boolean} [options.wholeWord=false] - Whether to match whole words only.
 * @param {boolean} [options.regExp=false] - Whether the search string is a regular expression.
 * @returns {RegExp} - The regular expression created from the search string and options.
 */
function toRegex(search, options) {
	const { caseSensitive = false, wholeWord = false, regExp = false } = options;

	let flags = caseSensitive ? "gm" : "gim";
	let regexString = regExp ? search : escapeStringRegexp(search);

	if (wholeWord) {
		const wordBoundary = "\\b";
		regexString = `${wordBoundary}${regexString}${wordBoundary}`;
	}

	try {
		return new RegExp(regexString, flags);
	} catch (error) {
		const [, message] = error.message.split(/:(.*)/);
		$resultOverview.classList.add("error");
		$resultOverview.textContent = strings["invalid regex"].replace(
			"{message}",
			message || error.message,
		);
		return null;
	}
}

/**
 * On cursor change event handler
 */
async function onCursorChange(line) {
	const result = results[line];
	if (!result) return;
	const { file, position } = result;
	const url = filesSearched[file]?.url;
	if (!position || !url) return;

	rememberResultScroll();
	Sidebar.hide();
	try {
		await navigateToResult(url, position);
	} catch (error) {
		console.warn(`Failed to focus search result at line ${line}.`, error);
	}
}

/**
 * When a file is added or removed from the file list
 * @param {import('lib/fileList').Tree} tree
 */
function onFileAdded(tree) {
	// Discovery emits add-file for every entry. After a timeout, retain the
	// snapshot results instead of repeatedly clearing them as entries arrive.
	if (pendingDiscoveryVersion === searchVersion) return;
	onFileUpdate(tree);
}

function onFileUpdate(tree) {
	if (!tree || tree?.children) return;
	markIndexDirty([tree.url]);
	onInput();
}

function onEditorFileUpdate(file) {
	const uri = file?.uri;
	if (uri) markIndexDirty([uri]);
	onInput();
}

function onEditorFileContentChanged(file) {
	const uri = file?.uri;
	if (!uri) return;
	markIndexDirty([uri]);
	if (!searchResult || replacing || !$search.value) return;
	if (helpers.isBinary(uri)) return;
	pendingEditedFiles.add(uri);
	scheduleIncrementalSearch();
}

function scheduleIncrementalSearch() {
	if (incrementalWorker || incrementalNativeSearchId) {
		for (const uri of activeIncrementalFiles) {
			pendingEditedFiles.add(uri);
		}
		incrementalSearchVersion += 1;
		terminateIncrementalWorker();
		cancelIncrementalNativeSearch();
		activeIncrementalFiles.clear();
	}
	clearTimeout(editedFileSearchTimer);
	editedFileSearchTimer = setTimeout(() => {
		editedFileSearchTimer = 0;
		void runIncrementalSearch();
	}, FILE_EDIT_DEBOUNCE_MS);
}

function cancelIncrementalSearch() {
	clearTimeout(editedFileSearchTimer);
	editedFileSearchTimer = 0;
	pendingEditedFiles.clear();
	activeIncrementalFiles.clear();
	incrementalSearchVersion += 1;
	terminateIncrementalWorker();
	cancelIncrementalNativeSearch();
}

function terminateIncrementalWorker() {
	if (!incrementalWorker) return;
	clearTimeout(incrementalWorker.searchWatchdog);
	incrementalWorker.terminate();
	incrementalWorker = null;
}

function cancelIncrementalNativeSearch() {
	if (!incrementalNativeSearchId || typeof sdcard === "undefined") return;
	try {
		sdcard.workspaceCancel(incrementalNativeSearchId);
	} catch {
		// ignore cancellation failures
	}
	incrementalNativeSearchId = null;
}

async function handleWorkerGetFile(worker, id, uri, isCurrent) {
	let readError;
	let content = "";
	try {
		content = await withTimeout(readSearchFileContent(uri), 30000);
		if (content === TIMEOUT) throw new Error("File read timed out");
	} catch (err) {
		readError = err?.message || String(err);
		if (isCurrent()) $error.value = readError;
	}

	if (!isCurrent()) return;
	worker.postMessage({
		id,
		action: "get-file",
		data: content,
		error: readError,
	});
}

function resolveIncrementalSearchFile(uri) {
	if (!uri || helpers.isBinary(uri)) return null;
	const listedFile = files(uri);
	if (listedFile && !listedFile.children) return listedFile;

	const searchedFile = filesSearched.find((item) => item.url === uri);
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

async function runIncrementalSearch() {
	if (!searchResult || replacing || !$search.value) {
		pendingEditedFiles.clear();
		return;
	}
	if (searching) return;

	const uris = [...pendingEditedFiles];
	pendingEditedFiles.clear();
	if (!uris.length) return;

	const search = $search.value;
	const options = getOptions();
	const regex = toRegex(search, options);
	if (!regex) return;

	const targetFiles = uris
		.map((uri) => resolveIncrementalSearchFile(uri))
		.filter(Boolean);
	if (!targetFiles.length) return;

	if (!currentSearchRegex) currentSearchRegex = regex;
	const version = searchVersion;
	const incVersion = ++incrementalSearchVersion;
	const collectedResults = new Map();
	const nativeFiles = targetFiles.filter((file) =>
		supportsNativeSearch(file.url),
	);
	const workerFiles = targetFiles.filter(
		(file) => !supportsNativeSearch(file.url),
	);
	const completedFiles = [];
	let remainingTasks =
		(nativeFiles.length ? 1 : 0) + (workerFiles.length ? 1 : 0);
	activeIncrementalFiles = new Set(targetFiles.map((file) => file.url));

	function finishIncrementalTask(filesDone = []) {
		if (version !== searchVersion || incVersion !== incrementalSearchVersion) {
			return;
		}
		completedFiles.push(...filesDone);
		remainingTasks -= 1;
		if (remainingTasks > 0) return;
		activeIncrementalFiles.clear();
		if (!replacing && completedFiles.length) {
			applyIncrementalSearchResults(completedFiles, collectedResults);
		}
		if (pendingEditedFiles.size && !editedFileSearchTimer) {
			void runIncrementalSearch();
		}
	}

	if (nativeFiles.length) {
		runIncrementalNativeSearch(
			nativeFiles,
			search,
			options,
			version,
			incVersion,
			collectedResults,
			finishIncrementalTask,
		);
	}
	if (workerFiles.length) {
		runIncrementalWorkerSearch(
			workerFiles,
			regex,
			options,
			version,
			incVersion,
			collectedResults,
			finishIncrementalTask,
		);
	}
}

function collectIncrementalResult(collectedResults, data) {
	if (!data?.file) return;
	const { file, matches = [], limited = false } = data;
	const existing = collectedResults.get(file.url);
	if (existing) {
		for (let i = 0; i < matches.length; i += ROW_SPLICE_CHUNK_SIZE) {
			existing.matches.push(...matches.slice(i, i + ROW_SPLICE_CHUNK_SIZE));
		}
		existing.limited = existing.limited || Boolean(limited);
		return;
	}
	collectedResults.set(file.url, {
		file,
		matches: [...matches],
		limited: Boolean(limited),
	});
}

function runIncrementalNativeSearch(
	nativeFiles,
	search,
	options,
	version,
	incVersion,
	collectedResults,
	finishTask,
) {
	const id = `search-inc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	const targetUrls = new Set(nativeFiles.map((file) => file.url));
	incrementalNativeSearchId = id;
	sdcard.workspaceSearch(
		{
			id,
			mode: "search",
			files: nativeFiles.map((file) => file.toJSON()),
			roots: [],
			search,
			options,
			overlays: getOpenFileOverlays(targetUrls),
			defaultEncoding: settings.value.defaultFileEncoding,
			useIndex: store.useIndex,
			batchResults: true,
		},
		(event) => {
			if (
				!event ||
				event.id !== id ||
				version !== searchVersion ||
				incVersion !== incrementalSearchVersion ||
				incrementalNativeSearchId !== id
			) {
				return;
			}
			switch (event.type || event.action) {
				case "search-result":
					collectIncrementalResult(collectedResults, event.data);
					break;
				case "search-results":
					if (Array.isArray(event.data)) {
						for (const item of event.data) {
							collectIncrementalResult(collectedResults, item);
						}
					}
					break;
				case "done-searching":
					incrementalNativeSearchId = null;
					finishTask(nativeFiles);
					break;
				case "error":
					console.error(event.error);
					$error.value = event.error || "Native search failed";
					incrementalNativeSearchId = null;
					finishTask();
					break;
				default:
					break;
			}
		},
		(error) => {
			if (
				version !== searchVersion ||
				incVersion !== incrementalSearchVersion ||
				incrementalNativeSearchId !== id
			) {
				return;
			}
			console.error(error);
			$error.value = error?.message || String(error);
			incrementalNativeSearchId = null;
			finishTask();
		},
	);
}

function runIncrementalWorkerSearch(
	workerFiles,
	regex,
	options,
	version,
	incVersion,
	collectedResults,
	finishTask,
) {
	const worker = getWorker();
	incrementalWorker = worker;

	worker.onmessage = async (e) => {
		if (
			version !== searchVersion ||
			incVersion !== incrementalSearchVersion ||
			incrementalWorker !== worker
		) {
			return;
		}

		const { action, error, data, id } = e.data;
		if (error) {
			window.log("error", error);
			console.error(error);
			return;
		}

		switch (action) {
			case "processing":
				clearTimeout(worker.searchWatchdog);
				worker.searchWatchdog = setTimeout(() => {
					if (
						version !== searchVersion ||
						incVersion !== incrementalSearchVersion ||
						incrementalWorker !== worker
					) {
						return;
					}
					$error.value = "Search timed out; simplify the expression";
					terminateIncrementalWorker();
					finishTask();
				}, 2000);
				break;

			case "processed":
				clearTimeout(worker.searchWatchdog);
				break;

			case "get-file": {
				await handleWorkerGetFile(
					worker,
					id,
					data,
					() =>
						version === searchVersion &&
						incVersion === incrementalSearchVersion &&
						incrementalWorker === worker,
				);
				break;
			}

			case "search-result": {
				clearTimeout(worker.searchWatchdog);
				collectIncrementalResult(collectedResults, data);
				worker.postMessage({ action: "result-ack", id });
				break;
			}

			case "done-searching":
				terminateIncrementalWorker();
				finishTask(workerFiles);
				break;

			default:
				break;
		}
	};

	worker.onerror = (e) => {
		console.error(e);
		if (
			version !== searchVersion ||
			incVersion !== incrementalSearchVersion ||
			incrementalWorker !== worker
		) {
			return;
		}
		$error.value = e.message || "Search worker failed";
		terminateIncrementalWorker();
		finishTask();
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

function applyIncrementalSearchResults(targetFiles, collectedResults) {
	for (const targetFile of targetFiles) {
		const result = collectedResults.get(targetFile.url);
		updateFileSearchResults(
			result?.file || targetFile,
			result?.matches || [],
			Boolean(result?.limited),
		);
	}
}

function findFileResultRanges(fileIndex) {
	const ranges = [];
	let i = 0;
	while (i < results.length) {
		if (results[i].file !== fileIndex) {
			i += 1;
			continue;
		}
		const start = i;
		while (i < results.length && results[i].file === fileIndex) {
			i += 1;
		}
		ranges.push({ start, end: i });
	}
	return ranges;
}

function updateFileSearchResults(file, matches, limited) {
	flushPendingResultText();
	const index = filesSearched.findIndex((item) => item.url === file.url);
	if (index < 0) {
		if (matches.length) addNewFileSearchResult(file, matches, limited);
		return;
	}

	if (!matches.length) {
		removeFileSearchResults(index);
		return;
	}

	const oldCount = fileNames[index]?.count || 0;
	const ranges = findFileResultRanges(index);
	const { displayRows, rows } = buildFileResultRows(
		index,
		matches,
		limited,
		false,
	);
	const text = formatSearchResultText(file, displayRows, limited, false);

	filesSearched[index] = Tree.fromJSON(file);
	fileNames[index] = {
		name: file.name,
		path: file.path,
		count: matches.length,
	};
	resultOverview.matchesCount += matches.length - oldCount;
	updateResultOverview();

	if (!ranges.length) {
		const prevLineCount = results.length;
		appendResultRows(rows);
		searchResult.replaceLines(prevLineCount, prevLineCount, text);
		return;
	}

	for (let i = ranges.length - 1; i >= 1; i -= 1) {
		const { start, end } = ranges[i];
		results.splice(start, end - start);
		searchResult.replaceLines(start, end, "");
	}

	const { start, end } = ranges[0];
	replaceResultRows(start, end - start, rows);
	searchResult.replaceLines(start, end, text);
}

function addNewFileSearchResult(file, matches, limited) {
	const newIndex = filesSearched.length;
	filesSearched.push(Tree.fromJSON(file));
	if (filesSearched.length === 1) searchResult.setValue("");
	resultOverview.filesCount += 1;
	resultOverview.matchesCount += matches.length;
	fileNames.push({
		name: file.name,
		path: file.path,
		count: matches.length,
	});
	updateResultOverview();
	const { displayRows, rows } = buildFileResultRows(
		newIndex,
		matches,
		limited,
		false,
	);
	const prevLineCount = results.length;
	appendResultRows(rows);
	const text = formatSearchResultText(file, displayRows, limited, false);
	searchResult.replaceLines(prevLineCount, prevLineCount, text);
}

function removeFileSearchResults(index) {
	const oldCount = fileNames[index]?.count || 0;
	const ranges = findFileResultRanges(index);
	for (let i = ranges.length - 1; i >= 0; i -= 1) {
		const { start, end } = ranges[i];
		results.splice(start, end - start);
		searchResult.replaceLines(start, end, "");
	}
	filesSearched.splice(index, 1);
	fileNames.splice(index, 1);
	for (const entry of results) {
		if (entry.file > index) entry.file -= 1;
	}
	resultOverview.filesCount = Math.max(0, resultOverview.filesCount - 1);
	resultOverview.matchesCount = Math.max(
		0,
		resultOverview.matchesCount - oldCount,
	);
	updateResultOverview();
	if (!results.length) {
		searchResult.setGhostText(strings["no result"], { row: 0, column: 0 });
	}
}

function appendResultRows(rows) {
	for (let i = 0; i < rows.length; i += ROW_SPLICE_CHUNK_SIZE) {
		results.push(...rows.slice(i, i + ROW_SPLICE_CHUNK_SIZE));
	}
}

function replaceResultRows(start, deleteCount, rows) {
	results.splice(start, deleteCount);
	for (let i = 0; i < rows.length; i += ROW_SPLICE_CHUNK_SIZE) {
		results.splice(start + i, 0, ...rows.slice(i, i + ROW_SPLICE_CHUNK_SIZE));
	}
}

function rememberResultScroll() {
	const position = searchResult?.getScrollPosition?.();
	if (!position) return;
	resultScrollTop = position.top;
	resultScrollLeft = position.left;
}

function restoreResultScroll() {
	cancelAnimationFrame(resultScrollRestoreFrame);
	resultScrollRestoreFrame = requestAnimationFrame(() => {
		resultScrollRestoreFrame = 0;
		searchResult?.setScrollPosition?.({
			top: resultScrollTop,
			left: resultScrollLeft,
		});
	});
}

function resetResultScroll() {
	resultScrollTop = 0;
	resultScrollLeft = 0;
	cancelAnimationFrame(resultScrollRestoreFrame);
	resultScrollRestoreFrame = 0;
}

/**
 * Add event listeners to file changes
 */
function addEvents() {
	files.on("add-file", onFileAdded);
	files.on("remove-file", onFileUpdate);
	files.on("add-folder", onInput);
	files.on("remove-folder", onInput);
	files.on("refresh", onInput);
	editorManager.on("rename-file", onEditorFileUpdate);
	editorManager.on("file-content-changed", onEditorFileContentChanged);
}

/**
 * Remove event listeners to file changes
 */
function removeEvents() {
	files.off("add-file", onFileAdded);
	files.off("remove-file", onFileUpdate);
	files.off("add-folder", onInput);
	files.off("remove-folder", onInput);
	files.off("refresh", onInput);
	editorManager.off("rename-file", onEditorFileUpdate);
	editorManager.off("file-content-changed", onEditorFileContentChanged);
}
