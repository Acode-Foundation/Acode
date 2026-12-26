import type { Values } from "./merge";

const STATE_KEY = "settings-sync";

export interface SyncState {
	userId: number;
	revision: number;
	/**
	 * What this device and the account both had after the last sync. A section
	 * is `null` when the account's values should win.
	 */
	base: { settings: Values | null; keyBindings: Values | null };
	/** 0 before the first sync. */
	syncedAt: number;
	/** What was sent, until a reply tells whether it arrived. */
	sent?: { settings: Values; keyBindings: Values };
}

/** Returns `null` while sync is off. */
export function loadState(): SyncState | null {
	try {
		return JSON.parse(localStorage.getItem(STATE_KEY) ?? "null");
	} catch (error) {
		console.error("Unable to read the settings sync state:", error);
		return null;
	}
}

export function saveState(state: SyncState): void {
	localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

export function clearState(): void {
	localStorage.removeItem(STATE_KEY);
}
