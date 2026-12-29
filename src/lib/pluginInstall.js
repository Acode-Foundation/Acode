import formatDownloadProgress from "./downloadProgress";

/** @type {Set<PluginInstall>} */
const activeInstalls = new Set();
/** @type {Set<(install: PluginInstall) => void>} */
const listeners = new Set();
/** @type {Set<(id: string) => void>} */
const installedListeners = new Set();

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
	/** How far the current step is, such as "45%". Empty when unknown. */
	progressText = "";
	canCancel = true;
	/** @type {Promise<void>} */
	finished;
	#controller = new AbortController();
	/** @type {{ id: string, name: string } | null} */
	#dependency = null;
	/** @type {Set<string>} */
	#neededPlugins = new Set();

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

	/**
	 * @param {string} id
	 * @returns {boolean} whether it is the plugin or the dependency being installed
	 */
	isInstalling(id) {
		return this.id === id || this.#dependency?.id === id;
	}

	/**
	 * Keeps a dependency from being uninstalled until this install ends.
	 * @param {string} id also when it was installed before
	 */
	keepDependency(id) {
		this.#neededPlugins.add(id);
	}

	/**
	 * @param {string} id
	 * @returns {boolean} whether the plugin being installed depends on it
	 */
	needs(id) {
		return this.#neededPlugins.has(id);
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
	 * @param {{ id: string, name: string }} dependency installed next
	 */
	startDependency(dependency) {
		this.#dependency = dependency;
		this.setMessage(strings.installing);
	}

	/** The dependency stays installed even if the plugin itself fails later. */
	finishDependency() {
		const { id } = this.#dependency;
		this.#dependency = null;
		this.setMessage(strings.installing);
		notify(installedListeners, id);
	}

	setMessage(message) {
		this.#update(message, null, "");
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

	allowCancel() {
		this.canCancel = true;
	}

	throwIfCancelled() {
		if (this.signal.aborted) throw createCancelledError();
	}

	async #run(task) {
		try {
			// A download that can't be aborted must not keep a cancelled install open.
			await Promise.race([task(), this.#whenCancelled()]);
			this.#settle("installed");
		} catch (error) {
			this.#settle(isInstallCancelled(error) ? "cancelled" : "failed");
			throw error;
		}
	}

	#whenCancelled() {
		return new Promise((resolve, reject) => {
			this.signal.addEventListener("abort", () =>
				reject(createCancelledError()),
			);
		});
	}

	#showProgress(done, total, label) {
		this.#update(
			label,
			total > 0 ? Math.min(100, (done / total) * 100) : null,
			formatDownloadProgress(done, total),
		);
	}

	#update(message, percent, progressText) {
		this.message = this.#dependency
			? `${this.#dependency.name}: ${message}`
			: message;
		this.percent = percent;
		this.progressText = progressText;
		this.#emit();
	}

	#settle(status) {
		if (this.status !== "active") return;
		this.status = status;
		activeInstalls.delete(this);
		this.#emit();
		if (status === "installed") notify(installedListeners, this.id);
	}

	#emit() {
		notify(listeners, this);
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
 * @param {string} id
 * @returns {PluginInstall | undefined} the install of a plugin, also as a dependency
 */
export function getInstallUsing(id) {
	return [...activeInstalls].find((install) => install.isInstalling(id));
}

/**
 * @param {string} id
 * @returns {boolean} whether a plugin that depends on it is being installed
 */
export function isNeededByInstall(id) {
	return [...activeInstalls].some((install) => install.needs(id));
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
 * @param {(id: string) => void} listener called with the id of each plugin that
 * was installed or updated, also as a dependency
 * @returns {() => void} unsubscribe
 */
export function onPluginInstalled(listener) {
	installedListeners.add(listener);
	return () => installedListeners.delete(listener);
}

export function createCancelledError() {
	return new InstallCancelledError(strings.cancelled);
}

/**
 * Many browser errors have the code 0 that `helpers.isCancelled` looks for, and
 * a plugin that fails to load may throw any of them.
 * @param {unknown} error
 * @returns {boolean} whether the user cancelled the install
 */
export function isInstallCancelled(error) {
	return error instanceof InstallCancelledError;
}

class InstallCancelledError extends Error {
	code = 0;
}

function notify(receivers, value) {
	for (const receiver of receivers) {
		// A view that fails to update must not fail the install.
		try {
			receiver(value);
		} catch (error) {
			console.error("Plugin install listener failed:", error);
		}
	}
}
