import fsOperation from "fileSystem";

const locks = new Map();
const prefix = "acode.preinstall.";

// Kept outside plugin directories and settings backups, including after uninstall.
export function setupDefaults(releases) {
	if (localStorage.getItem("versionCode") !== null) return;
	for (const { id } of releases) {
		if (!readState(id)) updateState(id, { phase: "pending" });
	}
}

export function readState(id) {
	if (typeof __FDROID__ !== "undefined" && __FDROID__) return null;
	try {
		return JSON.parse(localStorage.getItem(prefix + id));
	} catch {
		return null;
	}
}

export function updateState(id, patch) {
	const state = { ...readState(id), ...patch };
	localStorage.setItem(prefix + id, JSON.stringify(state));
	return state;
}

export function isPreinstalled(id) {
	const phase = readState(id)?.phase;
	return phase === "installed" || phase === "activating";
}

export function takeManualControl(id) {
	const state = readState(id);
	if (state && state.phase !== "manual") {
		// Keep a staged marker until recovery removes the unused files.
		updateState(id, { phase: "manual", catchUp: false });
	}
	return state;
}

export async function withPluginLock(id, action) {
	const previous = locks.get(id) || Promise.resolve();
	const current = previous.catch(() => {}).then(action);
	locks.set(id, current);
	try {
		return await current;
	} finally {
		if (locks.get(id) === current) locks.delete(id);
	}
}

export function receiptFile(id) {
	return `.preinstall-${id}.json`;
}

export async function recordActivation(id, plugin, signal) {
	const state = readState(id);
	if (
		state?.phase !== "activating" ||
		plugin.version !== state.version ||
		plugin.id !== id
	)
		return;
	const receipt = Array.from(
		crypto.getRandomValues(new Uint8Array(16)),
		(byte) => byte.toString(16).padStart(2, "0"),
	).join("");
	// Persist before reporting, even when Android kills the WebView immediately.
	const completed = {
		phase: "installed",
		receipt,
		version: plugin.version,
		catchUp: state.catchUp,
	};
	await fsOperation(DATA_STORAGE).createFile(
		receiptFile(id),
		JSON.stringify(completed),
	);
	if (signal?.aborted || readState(id)?.phase !== "activating") return;
	updateState(id, completed);
	window.dispatchEvent(new CustomEvent("preinstall-ready", { detail: plugin }));
}

export function needsSync({ id }) {
	const state = readState(id);
	return (
		state?.phase === "pending" ||
		state?.phase === "activating" ||
		state?.catchUp ||
		(state?.receipt && !state.reported && !state.rejected)
	);
}
