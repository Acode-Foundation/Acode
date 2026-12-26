import auth from "lib/auth";
import api, {
	type AccountCopy,
	type DocumentChanges,
	RequestError,
	type SettingsDocument,
} from "./api";
import { applyToDevice, readDevice } from "./device";
import {
	getChanges,
	getNextBase,
	isEmpty,
	merge,
	preferRemote,
	type Values,
} from "./merge";
import { loadState, type SyncState, saveState } from "./state";

const MAX_ROUNDS = 10;
const SETTINGS_PREFIX = "settings.";

/** `deleted`: another device deleted the account's copy. */
export type Outcome = "synced" | "deleted" | "other-account";

/**
 * Sends this device's changes and takes over the account's, until both match.
 * @param checkAccount Whether to look for changes when there is nothing to send
 * @param skipped Settings the account has no room for. More may be added.
 */
export default async function exchange(
	checkAccount: boolean,
	skipped: Set<string>,
): Promise<Outcome> {
	const user = await getProUser();
	let isCurrent = !checkAccount;

	for (let round = 0; round < MAX_ROUNDS; round++) {
		const state = loadState();
		if (user.id !== state?.userId) return "other-account";

		const base = getCompleteBase(state);
		if (!base) {
			if (!(await receive(await api.read(), skipped))) return "deleted";
			isCurrent = true;
			continue;
		}

		const local = await readDevice(base, skipped);
		const changes = {
			settings: getChanges(base.settings, local.settings),
			keyBindings: getChanges(base.keyBindings, local.keyBindings),
		};
		if (!isEmpty(changes.settings) || !isEmpty(changes.keyBindings)) {
			const conflict = await send(state, local, changes, skipped);
			// The server only accepts changes to the version it has.
			isCurrent = true;
			if (conflict && !(await receive(conflict, skipped))) return "deleted";
			continue;
		}

		if (isCurrent) return "synced";
		const copy = await api.read(state.revision);
		isCurrent = true;
		if (copy.unchanged) saveState({ ...state, syncedAt: Date.now() });
		else if (!(await receive(copy, skipped))) return "deleted";
	}
	throw new Error("Settings kept changing during the sync");
}

/**
 * Merges the account's copy into this device.
 * @returns `false` if the copy was deleted
 */
export async function receive(
	{ revision, data }: AccountCopy,
	skipped: Set<string>,
): Promise<boolean> {
	const state = loadState();
	if (!state || !data) return false;

	const known = state.base;
	const local = await readDevice(
		{ settings: known.settings ?? {}, keyBindings: known.keyBindings ?? {} },
		skipped,
	);
	const target = combine((section) =>
		merge(
			known[section] ?? preferRemote(local[section], data[section]),
			local[section],
			data[section],
		),
	);
	const applied = await applyToDevice(local, target, skipped);
	const base = combine((section) =>
		getNextBase(target[section], data[section], applied[section]),
	);
	saveState({ ...state, revision, base, syncedAt: Date.now() });
	return true;
}

export async function getProUser(refresh = false) {
	const user = await auth.getLoggedInUser(refresh);
	if (!user) throw new RequestError(401, { error: "Not signed in" });
	if (!user.acode_pro)
		throw new RequestError(403, { error: "Not a Pro account" });
	return user;
}

/** @returns The account's copy if it has changes this device doesn't know */
async function send(
	state: SyncState,
	local: SettingsDocument,
	changes: DocumentChanges,
	skipped: Set<string>,
): Promise<AccountCopy | undefined> {
	try {
		const { revision } = await api.write(state.revision, changes);
		saveState({ ...state, revision, base: local, syncedAt: Date.now() });
	} catch (error) {
		if (!(error instanceof RequestError)) throw error;
		const { status, body } = error;
		if (status === 409) return body as AccountCopy;
		const name = getRefusedSetting(error);
		if (!name || skipped.has(name)) throw error;
		skipped.add(name);
	}
}

function getRefusedSetting({ status, body }: RequestError): string | null {
	const isRefused = status === 413 || status === 400;
	if (!isRefused || !body.key?.startsWith(SETTINGS_PREFIX)) return null;
	return body.key.slice(SETTINGS_PREFIX.length);
}

function getCompleteBase({ base }: SyncState): SettingsDocument | null {
	const { settings, keyBindings } = base;
	return settings && keyBindings ? { settings, keyBindings } : null;
}

function combine(
	getSection: (section: keyof SettingsDocument) => Values,
): SettingsDocument {
	return {
		settings: getSection("settings"),
		keyBindings: getSection("keyBindings"),
	};
}
