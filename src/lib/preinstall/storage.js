import fsOperation from "fileSystem";
import Url from "utils/Url";
import {
	activateStaged,
	pendingSwaps,
	recoverSwap,
	removeIfPresent,
	stage,
	staging,
} from "../pluginStorage";
import settings from "../settings";
import { getBundle } from "./releases";
import {
	readState,
	receiptFile,
	takeManualControl,
	updateState,
	withPluginLock,
} from "./state";

export function disabled(id) {
	return settings.value.pluginsDisabled?.[id] === true;
}

export async function commitInitial(id, version, catchUp) {
	if (disabled(id) || (await fsOperation(PLUGIN_DIR, id).exists())) {
		takeManualControl(id);
		await discard(id);
		return false;
	}
	await placeInitial(id, version, catchUp);
	return true;
}

async function placeInitial(id, version, catchUp) {
	const activation = { phase: "activating", version, catchUp, fallback: false };
	await fsOperation(DATA_STORAGE, staging, id).createFile(
		".preinstall",
		JSON.stringify(activation),
	);
	updateState(id, activation);
	await activateStaged(id);
}

// Complete interrupted moves before scanning the plugin directory. A catch-up
// waits for the loader, so its backup covers activation as well as file moves.
export function recover(id) {
	return withPluginLock(id, async () => {
		await recoverSwap(id);
		const state = readState(id);
		const active = await fsOperation(PLUGIN_DIR, id).exists();
		const next = fsOperation(DATA_STORAGE, staging, id);
		if (state.phase === "pending" || state.phase === "activating") {
			const proof = fsOperation(DATA_STORAGE, receiptFile(id));
			if (await proof.exists()) {
				const saved = await proof.readFile("json").catch((error) => {
					if (!(error instanceof SyntaxError)) throw error;
				});
				if (
					saved?.phase === "installed" &&
					/^[a-f0-9]{32}$/.test(saved.receipt)
				) {
					updateState(id, saved);
					if (!active) takeManualControl(id);
					return;
				}
				// Creation is exclusive. An interrupted write was never reported.
				await proof.delete();
			}
			if (active) {
				const marker = fsOperation(PLUGIN_DIR, id, ".preinstall");
				if (await marker.exists()) {
					const { version, catchUp } = await marker.readFile("json");
					updateState(id, { phase: "activating", version, catchUp });
				}
				return;
			}
			if (state.phase === "pending") return;
			if (await next.exists()) {
				const candidate = await fsOperation(
					DATA_STORAGE,
					staging,
					id,
					"plugin.json",
				).readFile("json");
				updateState(id, { version: candidate.version });
				await activateStaged(id);
			} else updateState(id, { phase: "pending", version: null });
			return;
		}
		if (!state.staged) return;
		if (
			state.phase !== "installed" ||
			disabled(id) ||
			!active ||
			!(await next.exists())
		) {
			await discard(id);
			return;
		}
		const current = await fsOperation(PLUGIN_DIR, id, "plugin.json").readFile(
			"json",
		);
		if (current.version !== state.version || current.source) {
			takeManualControl(id);
			await discard(id);
		}
	});
}

export async function activateDefault(pin, load) {
	const { id } = pin;
	const state = readState(id);
	if (disabled(id) || !state || state.phase === "manual") return false;
	if (state.staged) {
		try {
			await activateStaged(id, load);
			updateState(id, { version: state.staged, staged: null });
			return true;
		} catch (error) {
			if (pendingSwaps.has(id)) throw error;
			console.warn("Plugin update reverted", id, error);
			await discard(id);
			if (disabled(id)) return false;
			await load();
			return true;
		}
	}
	try {
		if (state.fallback && state.version !== pin.version)
			throw new Error("Previous plugin activation timed out");
		await load();
	} catch (error) {
		if (
			state.phase !== "activating" ||
			state.version === pin.version ||
			disabled(id)
		)
			throw error;
		console.warn("Falling back to bundled plugin", id, error);
		const archive = await getBundle(pin);
		await stage(id, archive);
		if (disabled(id)) {
			await discard(id);
			return false;
		}
		// Never restore a release which has already failed initialization.
		await fsOperation(PLUGIN_DIR, id).delete();
		await placeInitial(id, pin.version, false);
		if (disabled(id)) return false;
		await load();
	}
	return true;
}

async function discard(id) {
	await removeIfPresent(Url.join(DATA_STORAGE, staging, id));
	updateState(id, { staged: null, catchUp: false });
}
