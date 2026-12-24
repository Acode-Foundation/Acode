const actions = new Set(["sync", "manifest", "cache", "packages"]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// Store the manifest last. Its digest prevents an interrupted or concurrent
// install from pairing the previous lockfile with a different dependency tree.
export default class ProjectStore {
	constructor(vm, control) {
		this.vm = vm;
		this.control = control;
	}

	request(id, action, options) {
		// The page fragment and socket messages may supply path segments only.
		const url = new URL("http://127.0.0.1");
		url.port = location.port;
		if (url.origin !== location.origin || !isUUID(this.control) || !isUUID(id) || !actions.has(action)) {
			throw new Error("Invalid terminal project request");
		}
		url.pathname = `/${this.control}/project/${id}/${action}`;
		// WebKit needs the default fetch mode to send Origin with our no-referrer policy.
		return fetch(url, { ...options, redirect: "error" });
	}

	async restore(id, type, mountPoint, digest) {
		const response = await this.request(id, type);
		if (response.status === 404) return false;
		if (!response.ok) throw new Error("Could not restore browser " + type);
		const bytes = await response.arrayBuffer();
		if (digest && digest !== await checksum(bytes)) return false;
		try {
			await this.vm.restore(bytes, { mountPoint });
			return true;
		} catch (error) {
			await this.vm.fs.rm(mountPoint, { force: true, recursive: true });
			console.warn("Discarded invalid browser " + type, error);
			return false;
		}
	}

	async save(id, modules, packages, manifest) {
		const bytes = await this.snapshot(modules);
		const digest = await checksum(bytes);
		await this.persist(id, "cache", bytes);
		const metadata = JSON.stringify({ ...manifest, digest });
		await this.persist(id, "manifest", new TextEncoder().encode(metadata));
		await this.persist(id, "packages", await this.snapshot(packages));
	}

	async snapshot(path) {
		return (await this.vm.fs.exists(path)) ? this.vm.snapshot(path) : new Uint8Array();
	}

	async persist(id, type, body) {
		const chunk = 4 * 1024 * 1024;
		for (let offset = 0; offset < Math.max(1, body.length); offset += chunk) {
			const response = await this.request(id, type, {
				method: "POST",
				headers: { "X-Acode-Size": String(body.length), "X-Acode-Offset": String(offset) },
				body: body.subarray(offset, offset + chunk),
			});
			if (!response.ok) throw new Error("Could not persist browser " + type + " (HTTP " + response.status + ")");
		}
	}
}

function isUUID(value) {
	return typeof value === "string" && uuid.test(value);
}

async function checksum(bytes) {
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return btoa(String.fromCharCode(...new Uint8Array(hash)));
}
