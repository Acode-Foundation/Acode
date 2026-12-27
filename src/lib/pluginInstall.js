import formatDownloadProgress from "./downloadProgress";

const CANCELLED = 0;

/** @type {Set<PluginInstall>} */
const activeInstalls = new Set();
/** @type {Map<string, Promise<void>>} last holder of each plugin's directory */
const directoryLocks = new Map();
/** @type {Set<(install: PluginInstall) => void>} */
const listeners = new Set();

/**
 * State of one plugin install, including its dependencies. It runs in the
 * background, so views read it from here instead of owning it.
 */
export default class PluginInstall {
	/** @type {"active"|"installed"|"failed"|"cancelled"} */
	status = "active";
	/** Percentage of the current step, or null when unknown. */
	percent = null;
	message = strings.installing;
	canCancel = true;
	/** @type {Array<() => Promise<void>>} */
	depsLoaders = [];
	/** @type {Promise<void>} */
	finished;
	#controller = new AbortController();
	#dependencyName = "";

	/**
	 * @param {string} source plugin id, or the URL it is installed from
	 * @param {string} [name]
	 * @param {string} [id] plugin id, when known before the archive is read
	 */
	constructor(source, name, id = source) {
		this.source = source;
		this.id = id;
		this.name = name || "Plugin";
	}

	get signal() {
		return this.#controller.signal;
	}

	/**
	 * @param {() => Promise<void>} task
	 * @returns {Promise<void>}
	 */
	start(task) {
		activeInstalls.add(this);
		this.finished = this.#run(task);
		this.#emit();
		return this.finished;
	}

	/**
	 * @param {{ id: string, name: string }} plugin
	 */
	identify({ id, name }) {
		this.id = id;
		this.name = name;
		this.#emit();
	}

	/**
	 * @param {string} [name] omit once the plugin itself is being installed
	 */
	setDependency(name = "") {
		this.#dependencyName = name;
	}

	setMessage(message) {
		this.#update(message, null);
	}

	/**
	 * @param {number} loaded bytes received
	 * @param {number} total total bytes, or 0 when unknown
	 */
	showDownloadProgress(loaded, total) {
		this.#showProgress(loaded, total, strings["downloading..."]);
	}

	/**
	 * @param {number} written files written
	 * @param {number} total files in the archive
	 */
	showWriteProgress(written, total) {
		this.#showProgress(written, total, strings.installing);
	}

	cancel() {
		if (!this.canCancel || this.status !== "active") return;
		this.#controller.abort();
		this.#settle("cancelled");
	}

	preventCancel() {
		this.canCancel = false;
	}

	throwIfCancelled() {
		if (this.signal.aborted) throw createCancelledError();
	}

	async #run(task) {
		try {
			await task();
			this.#settle("installed");
		} catch (error) {
			this.#settle(error?.code === CANCELLED ? "cancelled" : "failed");
			throw error;
		}
	}

	#showProgress(done, total, label) {
		this.#update(
			formatDownloadProgress(done, total, label),
			total > 0 ? Math.min(100, (done / total) * 100) : null,
		);
	}

	#update(message, percent) {
		this.message = this.#dependencyName
			? `${this.#dependencyName}: ${message}`
			: message;
		this.percent = percent;
		this.#emit();
	}

	#settle(status) {
		if (this.status !== "active") return;
		this.status = status;
		activeInstalls.delete(this);
		this.#emit();
	}

	#emit() {
		for (const listener of listeners) {
			// A view that fails to update must not fail the install.
			try {
				listener(this);
			} catch (error) {
				console.error("Plugin install listener failed:", error);
			}
		}
	}
}

/**
 * @param {string} idOrSource
 * @returns {PluginInstall | undefined}
 */
export function getActiveInstall(idOrSource) {
	return [...activeInstalls].find(
		({ id, source }) => id === idOrSource || source === idOrSource,
	);
}

/**
 * @param {(install: PluginInstall) => void} listener called on every state change
 * @returns {() => void} unsubscribe
 */
export function onInstallChange(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/**
 * Waits until no other install writes the plugin's directory. Installs that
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

/**
 * @returns {Error} an error recognised by `helpers.isCancelled`
 */
export function createCancelledError() {
	return Object.assign(new Error(strings.cancelled), {
		code: CANCELLED,
	});
}
