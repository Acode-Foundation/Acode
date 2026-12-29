import toast from "components/toast";
import auth, { loginEvents } from "lib/auth";
import linkPurchases from "lib/linkPurchases";
import appSettings from "lib/settings";
import {
	getErrorMessage,
	isAccountError,
	isOtherAccount,
} from "./accountErrors";
import api, { type SettingsDocument, type Version } from "./api";
import choosePreference, { type Preference } from "./choosePreference";
import {
	applyToDevice,
	hasOwnChoices,
	readDevice,
	type SkippedSettings,
} from "./device";
import exchange, {
	type Choose,
	getProUser,
	getUser,
	receive,
} from "./exchange";
import { clearState, loadState, type SyncState, saveState } from "./state";

/** The server allows 120 requests in 15 minutes. */
const CHANGE_DELAY = 10_000;
const RETRY_DELAY = 5 * 60_000;
const RESUME_INTERVAL = 5 * 60_000;

const NOTHING: SettingsDocument = { settings: {}, keyBindings: {} };

export interface SyncStatus {
	state: "off" | "waiting" | "syncing" | "synced" | "failed";
	error?: string;
	syncedAt?: number;
	/** Names of settings the account has no room for. */
	skipped: string[];
}

class SettingsSync {
	#queue: Promise<unknown> = Promise.resolve();
	#pendingSync: Promise<void> | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#watching = false;
	#checkAccount = true;
	#checkedAt = 0;
	#syncing = false;
	/** Whether the user left the question about a conflict unanswered. */
	#undecided = false;
	#error: string | undefined;
	#skipped: SkippedSettings = new Map();
	#listeners = new Set<() => void>();

	get status(): SyncStatus {
		const state = loadState();
		const skipped = [...this.#skipped.keys()];
		if (!state) return { state: "off", skipped };
		const { syncedAt } = state;
		if (this.#syncing) return { state: "syncing", syncedAt, skipped };
		if (this.#error)
			return { state: "failed", error: this.#error, syncedAt, skipped };
		const isSynced = syncedAt && !this.#undecided;
		return { state: isSynced ? "synced" : "waiting", syncedAt, skipped };
	}

	/** Calls the listener when the status changes, until the returned function is called. */
	onChange(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Resumes sync at startup if the user has turned it on. */
	start(): void {
		const state = loadState();
		if (!state) return;
		if (appSettings.restoredDefaults) {
			// The settings file was lost. Without this, the defaults that replaced
			// it would count as changes and overwrite the account's settings.
			state.base.settings = null;
			saveState(state);
		}
		this.#watch();
		this.sync();
	}

	/**
	 * Turns sync on for the signed-in account.
	 * @param choose Asks which settings to keep. Nothing changes without an answer.
	 */
	enable(choose: Choose): Promise<boolean> {
		return this.#enqueue(async () => {
			// Pro from a store may not have reached the account yet, for example right after the login.
			if (!(await getUser()).acode_pro) await linkPurchases();
			const user = await getProUser(true);
			const copy = await api.read(user.id);
			let preference: Preference | undefined = "device";
			if (copy.data) {
				const local = await readDevice(NOTHING, this.#skipped);
				preference = hasOwnChoices(local, copy.data)
					? await choose()
					: "account";
				if (!preference) return false;
			}
			const base: SyncState["base"] =
				preference === "account"
					? { settings: null, keyBindings: null }
					: NOTHING;
			const { revision } = copy;
			saveState({ userId: user.id, revision, base, syncedAt: 0 });
			this.#watch();
			if (copy.data) await receive(copy, this.#skipped);
			this.sync(false);
			return true;
		});
	}

	/** Stops sync on this device and keeps the account's copy. */
	disable(): Promise<void> {
		return this.#enqueue(async () => this.#stop());
	}

	/** Deletes the account's copy, which also turns sync off on other devices. */
	erase(): Promise<void> {
		return this.#enqueue(async () => {
			// The copy stays in the account while sync is off, and can be deleted then.
			await api.erase(loadState()?.userId ?? (await getUser(true)).id);
			this.#stop();
		});
	}

	async versions(): Promise<Version[]> {
		return api.versions(getUserId());
	}

	/** Goes back to an earlier version. Settings it doesn't know stay as they are. */
	restore(revision: number): Promise<void> {
		const restoring = this.#enqueue(async () => {
			const { data } = await api.readVersion(getUserId(), revision);
			const local = await readDevice(NOTHING, this.#skipped);
			const target = {
				settings: { ...local.settings, ...data.settings },
				keyBindings: { ...local.keyBindings, ...data.keyBindings },
			};
			await applyToDevice(local, target, this.#skipped);
		});
		return restoring.then(() => this.sync());
	}

	/** Exchanges changes with the account. Problems are reported by `status`. */
	sync(checkAccount = true): Promise<void> {
		this.#checkAccount ||= checkAccount;
		this.#clearTimer();
		this.#pendingSync ??= this.#enqueue(async () => {
			this.#pendingSync = null;
			if (!loadState()) return;
			this.#syncing = true;
			this.#undecided = false;
			this.#error = undefined;
			this.#emit();
			try {
				await this.#exchange();
			} catch (error) {
				this.#fail(error);
			} finally {
				this.#syncing = false;
				this.#emit();
			}
		});
		return this.#pendingSync;
	}

	async #exchange(): Promise<void> {
		const checkAccount = this.#checkAccount;
		this.#checkAccount = false;
		try {
			const outcome = await exchange(checkAccount, this.#skipped, () =>
				choosePreference(strings["sync conflict"]),
			);
			if (outcome === "undecided") {
				this.#undecided = true;
				return;
			}
			if (outcome === "deleted") toast(strings["sync deleted"]);
			if (outcome !== "synced") this.#stop();
			else if (checkAccount) this.#checkedAt = Date.now();
		} catch (error) {
			if (isOtherAccount(error)) return this.#stop();
			this.#checkAccount ||= checkAccount;
			throw error;
		}
	}

	#watch(): void {
		if (this.#watching) return;
		this.#watching = true;
		const onChange = () => this.#schedule(CHANGE_DELAY);
		appSettings.on("update:after", onChange);
		sdcard.watchFile(KEYBINDING_FILE, onChange, (error: unknown) =>
			console.error("Unable to watch key bindings to sync:", error),
		);
		loginEvents.addListener(() => this.sync());
		window.addEventListener("online", () => {
			if (!this.#undecided) this.sync();
		});
		document.addEventListener("pause", () => {
			if (this.#timer) this.sync(false);
		});
		document.addEventListener("resume", () => {
			if (this.#undecided) return;
			if (Date.now() - this.#checkedAt > RESUME_INTERVAL) this.sync();
		});
	}

	/**
	 * Doesn't restart a running timer, or constant changes would never sync, and
	 * doesn't repeat an unanswered question after every change.
	 */
	#schedule(delay: number): void {
		if (this.#timer || this.#undecided || !loadState()) return;
		this.#timer = setTimeout(() => this.sync(false), delay);
	}

	#clearTimer(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}

	#fail(error: unknown): void {
		console.error("Unable to sync settings:", error);
		this.#error = getErrorMessage(error);
		if (!isAccountError(error)) this.#schedule(RETRY_DELAY);
	}

	#stop(): void {
		this.#clearTimer();
		this.#undecided = false;
		this.#error = undefined;
		this.#skipped.clear();
		clearState();
		this.#emit();
	}

	/** Runs one task at a time, so that they never act on each other's state. */
	#enqueue<Result>(task: () => Promise<Result>): Promise<Result> {
		const result = this.#queue.then(task);
		this.#queue = result.catch(() => {});
		return result;
	}

	#emit(): void {
		for (const listener of this.#listeners) listener();
	}
}

export default new SettingsSync();

function getUserId(): number {
	const state = loadState();
	if (!state) throw new Error("Settings sync is off");
	return state.userId;
}
