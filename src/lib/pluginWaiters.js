export function pluginLoadError(pluginId) {
	return new Error(`Plugin '${pluginId}' failed to load.`);
}

export function waitForPlugin(waiters, pluginId, state) {
	if (state.isLoaded(pluginId)) return Promise.resolve(true);
	if (state.isInitialPluginLoadComplete() && !state.isPluginLoading(pluginId)) {
		return Promise.reject(pluginLoadError(pluginId));
	}
	return waiters.waitFor(pluginId);
}

export default class PluginWaiters {
	#waiters = new Map();

	waitFor(pluginId) {
		let deferred = this.#waiters.get(pluginId);
		if (!deferred) {
			let resolve;
			let reject;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			deferred = { promise, resolve, reject };
			this.#waiters.set(pluginId, deferred);
		}
		return deferred.promise;
	}

	resolve(pluginId, value = true) {
		const deferred = this.#waiters.get(pluginId);
		if (!deferred) return;

		this.#waiters.delete(pluginId);
		deferred.resolve(value);
	}

	reject(pluginId, error) {
		const deferred = this.#waiters.get(pluginId);
		if (!deferred) return;

		this.#waiters.delete(pluginId);
		deferred.reject(error);
	}

	rejectAll(getError, filter) {
		for (const [pluginId, deferred] of this.#waiters) {
			if (filter && !filter(pluginId)) continue;
			this.#waiters.delete(pluginId);
			let error;
			try {
				error = getError(pluginId);
			} catch (cause) {
				error = cause instanceof Error ? cause : new Error(String(cause));
			}
			deferred.reject(error);
		}
	}
}
