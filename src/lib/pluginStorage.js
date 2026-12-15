import fsOperation from "fileSystem";
import Url from "utils/Url";
import { extractPlugin } from "./pluginArchive";

export const staging = ".preinstall-staging";
const manualStaging = ".plugin-staging";
const backup = ".plugin-backup";
const journal = ".plugin-swaps";
export const pendingSwaps = new Set();

export async function stage(id, archive, manual = false) {
	await recoverSwap(id);
	const root = manual ? manualStaging : staging;
	const directory = Url.join(DATA_STORAGE, root, id);
	await removeIfPresent(directory);
	await ensureDirectory(root);
	await fsOperation(DATA_STORAGE, root).createDirectory(id);
	try {
		return await extractPlugin(archive, directory);
	} catch (error) {
		await removeIfPresent(directory);
		throw error;
	}
}

// Keep a native marker until init succeeds. A force-stop can lose recent
// WebView storage writes, and a failed Android move can leave a partial copy.
export async function activateStaged(id, activate, manual = false) {
	await recoverSwap(id);
	const active = fsOperation(PLUGIN_DIR, id);
	const replacing = await active.exists();
	await ensureDirectory(journal);
	if (replacing) {
		await ensureDirectory(backup);
		await removeIfPresent(Url.join(DATA_STORAGE, backup, id));
	}
	await fsOperation(DATA_STORAGE, journal).createDirectory(id);
	pendingSwaps.add(id);
	try {
		if (replacing) await active.moveTo(Url.join(DATA_STORAGE, backup));
		await fsOperation(DATA_STORAGE, journal, id).createFile(
			replacing ? "replacing" : "creating",
			"1",
		);
		await fsOperation(
			DATA_STORAGE,
			manual ? manualStaging : staging,
			id,
		).moveTo(PLUGIN_DIR);
		await activate?.();
		await finish(id);
	} catch (error) {
		await recoverSwap(id);
		throw error;
	}
	if (replacing)
		await removeIfPresent(Url.join(DATA_STORAGE, backup, id)).catch(
			console.warn,
		);
}

export async function recoverPluginSwaps() {
	const directory = fsOperation(DATA_STORAGE, journal);
	if (!(await directory.exists())) return;
	for (const entry of await directory.lsDir()) {
		if (!entry.isDirectory) continue;
		pendingSwaps.add(entry.name);
		await recoverSwap(entry.name).catch(console.warn);
	}
}

export async function recoverSwap(id) {
	if (!pendingSwaps.has(id)) return;
	const active = Url.join(PLUGIN_DIR, id);
	const previous = fsOperation(DATA_STORAGE, backup, id);
	if (await fsOperation(DATA_STORAGE, journal, id, "creating").exists()) {
		await removeIfPresent(active);
		await removeIfPresent(Url.join(DATA_STORAGE, staging, id));
	} else if (
		(await fsOperation(active).exists()) &&
		!(await fsOperation(DATA_STORAGE, journal, id, "replacing").exists())
	) {
		// The original is intact and the backup didn't finish copying.
		await removeIfPresent(Url.join(DATA_STORAGE, backup, id));
	} else if (await previous.exists()) {
		await removeIfPresent(active);
		await previous.moveTo(PLUGIN_DIR);
	}
	await finish(id);
}

async function finish(id) {
	await fsOperation(DATA_STORAGE, journal, id).delete();
	pendingSwaps.delete(id);
}

async function ensureDirectory(name) {
	if (await fsOperation(DATA_STORAGE, name).exists()) return;
	try {
		await fsOperation(DATA_STORAGE).createDirectory(name);
	} catch (error) {
		if (!(await fsOperation(DATA_STORAGE, name).exists())) throw error;
	}
}

export async function removeIfPresent(url) {
	const entry = fsOperation(url);
	if (await entry.exists()) await entry.delete();
}
