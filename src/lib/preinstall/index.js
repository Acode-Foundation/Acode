import fsOperation from "fileSystem";
import { loadPluginWithTimeout } from "../loadPlugins";
import { stage } from "../pluginStorage";
import { getPackage, request } from "./releases";
import {
	needsSync,
	readState,
	takeManualControl,
	updateState,
	withPluginLock,
} from "./state";
import { commitInitial, disabled } from "./storage";

export function startPreinstalls(releases) {
	let running;
	let timer;
	let delay = 30000;
	window.addEventListener("online", retry);
	document.addEventListener("resume", retry);
	window.addEventListener("preinstall-ready", retry);
	return retry();

	function retry() {
		if (running) return running;
		clearTimeout(timer);
		const online = navigator.onLine !== false;
		running = sync(releases, online)
			.catch(console.warn)
			.finally(() => {
				running = null;
				if (releases.some(needsSync)) {
					// An offline or slow activation already has an event to wake it.
					if (navigator.onLine === false || !releases.some(needsRetry)) return;
					// The connection may have returned while we extracted the bundles.
					if (!online) return retry();
					timer = setTimeout(retry, delay);
					delay = Math.min(delay * 2, 3600000);
				} else {
					window.removeEventListener("online", retry);
					document.removeEventListener("resume", retry);
					window.removeEventListener("preinstall-ready", retry);
				}
			});
		return running;
	}
}

function needsRetry(pin) {
	return needsSync(pin) && readState(pin.id)?.phase !== "activating";
}

async function sync(releases, online) {
	const deadline = Date.now() + 5000;
	const candidates = releases.filter(needsSync);
	const catalog =
		online &&
		candidates.some(({ id }) => {
			const state = readState(id);
			return (
				state.phase === "pending" ||
				(state.phase === "installed" && state.catchUp)
			);
		})
			? request("/preinstall/manifest", deadline).catch(() => null)
			: null;
	await Promise.all(
		candidates.map(async (pin) => {
			const { id } = pin;
			try {
				await prepare(pin, await catalog, deadline);
			} catch (error) {
				console.warn("Could not prepare default plugin", id, error);
			}
			const state = readState(id);
			if (online && state?.receipt && !state.reported && !state.rejected) {
				try {
					const result = await request(`/${id}/preinstall`, Date.now() + 5000, {
						receipt: state.receipt,
					});
					if (result?.ok === true) updateState(id, { reported: true });
				} catch (error) {
					if ([400, 404].includes(error.status))
						updateState(id, { rejected: true });
				}
			}
		}),
	);
}

async function prepare(pin, catalog, deadline) {
	const { id } = pin;
	const state = readState(id);
	const initial = state.phase === "pending";
	if (!initial && !(state.phase === "installed" && state.catchUp)) return;
	const installed = await fsOperation(PLUGIN_DIR, id).exists();
	if (disabled(id) || (initial ? installed : !installed)) {
		if (initial) takeManualControl(id);
		else updateState(id, { catchUp: false });
		return;
	}
	const { archive, checked } = await getPackage(
		pin,
		state.version || pin.version,
		catalog,
		initial ? deadline : Date.now() + 30000,
		initial,
	);
	const activate = await withPluginLock(id, async () => {
		if (readState(id)?.phase !== state.phase || disabled(id)) return;
		if (!archive) {
			if (checked) updateState(id, { catchUp: false });
			return;
		}
		await stage(id, archive);
		const version = archive.plugin.version;
		if (!initial) {
			updateState(id, { staged: version, catchUp: false });
			return false;
		}
		return commitInitial(id, version, !checked);
	});
	if (activate) await loadPluginWithTimeout(id, false, pin);
}
