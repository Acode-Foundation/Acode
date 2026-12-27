/**
 * Loads the terminal manager (and xterm) on demand so it stays out of the
 * startup bundle.
 */

import helpers from "utils/helpers";

export const TERMINAL_SESSION_STORAGE_KEY = "acodeTerminalSessions";

/** @type {import("./terminalManager").default | null} */
let manager = null;
/** @type {Promise<import("./terminalManager").default> | null} */
let loading = null;

/**
 * The terminal manager if it has already been loaded, otherwise null.
 */
export function getLoadedTerminalManager() {
	return manager;
}

/**
 * Whether terminals from an earlier run are saved for restoring.
 */
export function hasPersistedSessions() {
	const sessions = helpers.parseJSON(
		localStorage.getItem(TERMINAL_SESSION_STORAGE_KEY),
	);
	return Array.isArray(sessions) && sessions.length > 0;
}

/**
 * Loads the terminal manager, reusing the pending load if one is in flight.
 * @returns {Promise<import("./terminalManager").default>}
 */
export function loadTerminalManager() {
	loading ??= import(
		/* webpackChunkName: "terminal" */ "./terminalManager"
	).then(
		({ default: terminalManager }) => {
			manager = terminalManager;
			return terminalManager;
		},
		(error) => {
			// Allow a later call to retry instead of caching the failure.
			loading = null;
			throw error;
		},
	);
	return loading;
}
