import auth from "lib/auth";
import linkPurchases, { finishLinking } from "lib/linkPurchases";
import api, {
	type AccountCopy,
	type DocumentChanges,
	RequestError,
	type SettingsDocument,
} from "./api";
import type { Preference } from "./choosePreference";
import {
	applyToDevice,
	readDevice,
	releaseChanged,
	type SkippedSettings,
	withNewDefaults,
} from "./device";
import {
	getBaseToPrefer,
	getChanges,
	getNextBase,
	includesChanges,
	isEmpty,
	merge,
	type Values,
} from "./merge";
import { loadState, type SyncState, saveState } from "./state";

const MAX_ROUNDS = 10;
const SETTINGS_PREFIX = "settings.";

/**
 * `deleted`: another device deleted the account's copy.
 * `undecided`: both sides changed, and the user didn't choose which to keep.
 */
export type Outcome = "synced" | Interruption;

type Interruption = "deleted" | "undecided" | "other-account";

export type Choose = () => Promise<Preference | undefined>;

/**
 * Sends this device's changes and takes over the account's, until both match.
 * @param checkAccount Whether to look for changes when there is nothing to send
 * @param skipped Settings the account has no room for. More may be added.
 * @param choose Asks which settings to keep when both sides changed
 */
export default async function exchange(
	checkAccount: boolean,
	skipped: SkippedSettings,
	choose: Choose,
): Promise<Outcome> {
	let isCurrent = !checkAccount;
	releaseChanged(skipped);

	for (let round = 0; round < MAX_ROUNDS; round++) {
		const state = loadState();
		if (!state || !(await isSignedIn(state))) return "other-account";

		const base = getCompleteBase(state);
		if (!base) {
			const interruption = await receive(await api.read(state.userId), skipped);
			if (interruption) return interruption;
			isCurrent = true;
			continue;
		}

		if (state.sent) {
			await confirmSent(state, state.sent);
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
			const interruption =
				conflict && (await accept(conflict, skipped, choose));
			if (interruption) return interruption;
			continue;
		}

		if (isCurrent) return "synced";
		const copy = await api.read(state.userId, state.revision);
		isCurrent = true;
		if (copy.unchanged) {
			saveState({ ...state, syncedAt: Date.now() });
			continue;
		}
		const interruption = await accept(copy, skipped, choose);
		if (interruption) return interruption;
	}
	throw new Error("Settings kept changing during the sync");
}

/**
 * Merges the account's copy into this device.
 * @returns Why it wasn't merged, if so
 */
export async function receive(
	{ revision, data }: AccountCopy,
	skipped: SkippedSettings,
): Promise<Interruption | undefined> {
	const state = loadState();
	if (!state || !(await isSignedIn(state))) return "other-account";
	if (!data) return "deleted";

	const known = state.base;
	const local = await readDevice(
		{ settings: known.settings ?? {}, keyBindings: known.keyBindings ?? {} },
		skipped,
	);
	const target = combine((section) =>
		merge(
			known[section] ?? getBaseToPrefer(data[section], local[section]),
			local[section],
			data[section],
		),
	);
	const applied = await applyToDevice(local, target, skipped);
	const base = combine((section) =>
		getNextBase(target[section], data[section], applied[section]),
	);
	saveState({
		...state,
		revision,
		base,
		sent: undefined,
		syncedAt: Date.now(),
	});
}

export async function getUser(refresh = false) {
	const user = await auth.getLoggedInUser(refresh);
	if (!user) throw new RequestError(401, { error: "Not signed in" });
	return user;
}

/** @param refresh Whether the user asked for it, so that nothing is answered from memory */
export async function getProUser(refresh = false) {
	let user = await getUser(refresh);
	if (!user.acode_pro) {
		// Pro from a store may not have reached the account yet, for example right after the login.
		await (refresh ? linkPurchases() : finishLinking());
		user = await getUser();
	}
	if (!user.acode_pro)
		throw new RequestError(403, { error: "Not a Pro account" });
	return user;
}

/**
 * Whether the account that sync was turned on for is still signed in. Another
 * one can sign in during a request, and later requests would then use it.
 */
async function isSignedIn({ userId }: SyncState): Promise<boolean> {
	return (await getProUser()).id === userId;
}

/** Like `receive`, but asks first when both sides changed. */
async function accept(
	copy: AccountCopy,
	skipped: SkippedSettings,
	choose: Choose,
): Promise<Interruption | undefined> {
	const state = loadState();
	if (!state || !(await isSignedIn(state))) return "other-account";
	if (!(await settleConflict(copy, skipped, choose))) return "undecided";
	return receive(copy, skipped);
}

/** @returns The account's copy if it has changes this device doesn't know */
async function send(
	state: SyncState,
	local: SettingsDocument,
	changes: DocumentChanges,
	skipped: SkippedSettings,
): Promise<AccountCopy | undefined> {
	saveState({ ...state, sent: local });
	try {
		const { revision } = await api.write(state.userId, state.revision, changes);
		saveState({ ...state, revision, base: local, syncedAt: Date.now() });
	} catch (error) {
		if (!(error instanceof RequestError) || error.status >= 500) throw error;
		saveState(state);
		const { status, body } = error;
		if (status === 409) return body as AccountCopy;
		const name = getRefusedSetting(error, changes);
		if (!name || skipped.has(name)) throw error;
		skipped.set(name, changes.settings.set[name]);
	}
}

/**
 * Finds out whether changes arrived whose reply got lost. Otherwise they would
 * look like changes from another device.
 */
async function confirmSent(
	state: SyncState,
	sent: SettingsDocument,
): Promise<void> {
	const { revision, data } = await api.read(state.userId, state.revision);
	const hasArrived =
		data &&
		isEmpty(getChanges(sent.settings, data.settings)) &&
		isEmpty(getChanges(sent.keyBindings, data.keyBindings));
	saveState({
		...state,
		...(hasArrived && { revision, base: sent, syncedAt: Date.now() }),
		sent: undefined,
	});
}

/**
 * Lets the user choose when this device and the account changed since the last
 * sync. Nothing changes without an answer.
 * @returns `false` if the user didn't choose
 */
async function settleConflict(
	{ data }: AccountCopy,
	skipped: SkippedSettings,
	choose: Choose,
): Promise<boolean> {
	const state = loadState();
	const knownBase = state && getCompleteBase(state);
	if (!knownBase || !data) return true;

	const local = await readDevice(knownBase, skipped);
	const base = withNewDefaults(knownBase, local, data);
	saveState({ ...state, base });
	const sections = ["settings", "keyBindings"] as const;
	const isAccountUnchanged = sections.every((section) =>
		isEmpty(getChanges(base[section], data[section])),
	);
	const accountBase = combine((section) =>
		getBaseToPrefer(data[section], local[section], base[section]),
	);
	const isHarmless = sections.every((section) =>
		includesChanges(
			merge(accountBase[section], local[section], data[section]),
			getChanges(base[section], local[section]),
		),
	);
	if (isAccountUnchanged || isHarmless) return true;

	const preference = await choose();
	if (!preference) return false;
	const deviceBase = combine((section) =>
		getBaseToPrefer(local[section], data[section], base[section]),
	);
	saveState({
		...state,
		base: preference === "account" ? accountBase : deviceBase,
	});
	return true;
}

function getRefusedSetting(
	{ status, body }: RequestError,
	changes: DocumentChanges,
): string | null {
	if (status !== 413 && status !== 400) return null;
	// A request that is too large isn't read, so the server can't name a setting.
	const key = body.key ?? (status === 413 ? getLargestKey(changes) : null);
	if (!key?.startsWith(SETTINGS_PREFIX)) return null;
	return key.slice(SETTINGS_PREFIX.length);
}

/** @returns The key of the largest value that was sent, as `section.key` */
function getLargestKey(changes: DocumentChanges): string | null {
	let largest = { size: -1, key: null as string | null };
	for (const [section, { set }] of Object.entries(changes)) {
		for (const [key, value] of Object.entries(set)) {
			const size = JSON.stringify(value).length;
			if (size > largest.size) largest = { size, key: `${section}.${key}` };
		}
	}
	return largest.key;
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
