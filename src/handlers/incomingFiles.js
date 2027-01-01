import Sidebar from "components/sidebar";
import actionStack from "lib/actionStack";
import fileTypeHandler from "lib/fileTypeHandler";
import {
	isHandlerReady,
	isInitialPluginLoadComplete,
	onHandlersReady,
} from "lib/loadPlugins";
import openFile, { acquireTitleLoader } from "lib/openFile";
import closePages from "utils/closePages";
import helpers from "utils/helpers";
import { mayNeedPluginHandler, searchPluginFor } from "./documentPlugins";
import reportUnopenedFiles from "./reportUnopenedFiles";
import { readSavedFiles, writeSavedFiles } from "./savedFiles";

/**
 * How long files opened from other apps wait for plugins at startup. After
 * this, only files a plugin may handle keep waiting for every plugin, so one
 * slow plugin no longer delays everything else.
 */
const PLUGIN_GRACE_MS = 1000;

const { pending, waiting, persisted } = readSavedFiles();
/**
 * Batches wait for restored files and plugin handlers, then open sequentially.
 * @type {Array<{uris: string[], invalid: boolean}>}
 */
const pendingIntents = pending.length
	? [{ uris: pending, invalid: false }]
	: [];
/**
 * Names by URI of documents that no plugin can open yet. They open as soon as
 * the user installs or enables one that can.
 * @type {Map<string, string>}
 */
const waitingDocuments = new Map(waiting);
/** Files that stay readable after a restart, so their tabs can be restored. */
const persistedUris = new Set(persisted);
const restoredDocuments = new Set(waitingDocuments.keys());
/** Waiting documents that the user has not been told about yet. */
const unannounced = new Set();
let opening;
let isRunRequested = false;
let pluginGraceElapsed = false;
let releaseTitleLoader;
/** The files left in the batch that is opening. */
let unopened = [];

/**
 * Opens files that other apps share, once files are restored and any plugin
 * they need is ready.
 * @param {unknown[]} incoming
 * @param {boolean} [mayBeRepeated] Whether the system may have delivered these
 * files before the page reloaded. Documents that already wait then keep waiting.
 * @param {string[]} [persisted] The files that stay readable after a restart
 */
export default async function openIncomingFiles(
	incoming,
	mayBeRepeated = false,
	persisted = [],
) {
	for (const uri of persisted) persistedUris.add(uri);
	const uris = [
		...new Set(
			incoming.filter(
				(uri) => typeof uri === "string" && /^(content|file):\/\//i.test(uri),
			),
		),
	];
	const newUris = uris.filter(
		(uri) => !isPending(uri) && !(mayBeRepeated && restoredDocuments.has(uri)),
	);
	for (const uri of newUris) waitingDocuments.delete(uri);
	pendingIntents.push({
		uris: newUris,
		invalid: incoming.some((uri) => !uris.includes(uri)),
	});
	saveFiles();
	await processPendingIntents();
}

/**
 * Starts the plugin grace period and opens files as plugins load. Call it when
 * the initial plugin load starts.
 */
export function startPluginGracePeriod() {
	onHandlersReady(openWaitingDocuments);
	// Theme plugins, which may handle documents too, have already loaded.
	openWaitingDocuments();
	setTimeout(() => {
		pluginGraceElapsed = true;
		void processPendingIntents().catch(reportError);
	}, PLUGIN_GRACE_MS);
}

/**
 * Drain once files are restored and either every plugin has loaded (even
 * partially failed) or the grace period is over and no pending file may need
 * a plugin handler.
 */
export async function processPendingIntents() {
	if (sessionStorage.getItem("isfilesRestored") !== "true") return;
	if (!isInitialPluginLoadComplete() && !pluginGraceElapsed) return;
	if (opening) {
		isRunRequested = true;
		return opening;
	}
	if (!pendingIntents.length) return;
	isRunRequested = false;
	opening = (async () => {
		let isOpened = false;
		while (pendingIntents.length) {
			// A plugin that loads meanwhile may put its documents first.
			const [batch] = pendingIntents;
			// Keep the order: a file that may need a plugin holds back the rest.
			if (
				!isInitialPluginLoadComplete() &&
				(await mayNeedPluginHandler(batch.uris))
			) {
				releaseTitleLoader ??= acquireTitleLoader();
				break;
			}
			// Not after a file opened, as a plugin may show it in a page of its own.
			if (batch.uris.length && !isOpened) await closePages();
			pendingIntents.splice(pendingIntents.indexOf(batch), 1);
			if (await openBatch(batch)) isOpened = true;
		}
		if (isOpened && actionStack.has("sidebar")) Sidebar.hide();
		const unsupported = [...waitingDocuments]
			.filter(([uri]) => unannounced.has(uri))
			.map(([, name]) => name);
		if (!unsupported.length) return;
		try {
			await searchPluginFor(unsupported, isOpened);
		} finally {
			unannounced.clear();
			saveFiles();
		}
	})().finally(() => {
		opening = undefined;
		if (!pendingIntents.length) {
			releaseTitleLoader?.();
			releaseTitleLoader = undefined;
		} else if (isRunRequested || isInitialPluginLoadComplete()) {
			// A file or its plugin arrived after the last file was checked.
			void processPendingIntents().catch(reportError);
		}
	});
	return opening;
}

/**
 * @param {{uris: string[], invalid: boolean}} batch
 * @returns {Promise<boolean>} Whether any file opened
 */
async function openBatch({ uris, invalid }) {
	const failures = invalid ? [strings["invalid shared file"]] : [];
	let isOpened = false;
	for (const [index, uri] of uris.entries()) {
		// Forget a file before opening it, so one that crashes the page is not
		// retried, but keep the rest.
		waitingDocuments.delete(uri);
		unopened = uris.slice(index + 1);
		saveFiles();
		try {
			const result = await openFile(uri, {
				mode: "single",
				render: true,
				persistInSession: persistedUris.has(uri),
				external: true,
			});
			if (result !== false) isOpened = true;
		} catch (error) {
			console.error("Unable to open incoming file", error);
			const filename = error?.filename || uri;
			if (error?.code === "DOCUMENT_HANDLER_UNAVAILABLE") {
				waitingDocuments.set(uri, filename);
				unannounced.add(uri);
			} else {
				failures.push(filename);
			}
		}
	}
	saveFiles();
	if (failures.length) await reportUnopenedFiles(failures).catch(reportError);
	return isOpened;
}

/** Opens the documents that a plugin can handle by now. */
function openWaitingDocuments() {
	const uris = [...waitingDocuments]
		.filter(([, name]) => {
			const handler = fileTypeHandler.getFileHandler(name);
			return handler && isHandlerReady(handler.id);
		})
		.map(([uri]) => uri);
	if (uris.length) {
		for (const uri of uris) waitingDocuments.delete(uri);
		pendingIntents.unshift({ uris, invalid: false });
		saveFiles();
	}
	if (pendingIntents.length) void processPendingIntents().catch(reportError);
}

function reportError(error) {
	helpers.error(error);
}

function isPending(uri) {
	return (
		unopened.includes(uri) ||
		pendingIntents.some(({ uris }) => uris.includes(uri))
	);
}

function saveFiles() {
	const documents = [...waitingDocuments];
	const pending = [
		...documents.map(([uri]) => uri).filter((uri) => unannounced.has(uri)),
		...unopened,
		...pendingIntents.flatMap(({ uris }) => uris),
	];
	const waiting = documents.filter(([uri]) => !unannounced.has(uri));
	writeSavedFiles({
		pending,
		waiting,
		persisted: [...pending, ...waiting.map(([uri]) => uri)].filter((uri) =>
			persistedUris.has(uri),
		),
	});
}
