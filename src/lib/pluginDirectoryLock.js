/** @type {Map<string, Promise<void>>} last holder of each plugin's directory */
const directoryLocks = new Map();

/**
 * Waits for whatever is using the plugin's directory right now.
 * @param {string} id plugin id
 * @returns {Promise<void>}
 */
export async function waitForPluginDirectory(id) {
	await directoryLocks.get(id);
}

/**
 * Waits until nothing else writes, loads or deletes the plugin. Installs that
 * share a dependency run at the same time.
 * @param {string} id plugin id
 * @returns {Promise<() => void>} unlock
 */
export async function lockPluginDirectory(id) {
	const previous = directoryLocks.get(id);
	let unlock;
	const lock = new Promise((resolve) => {
		unlock = resolve;
	});
	directoryLocks.set(id, lock);
	await previous;
	return () => {
		if (directoryLocks.get(id) === lock) directoryLocks.delete(id);
		unlock();
	};
}
