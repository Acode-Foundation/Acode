// Store the manifest last. Its digest prevents an interrupted or concurrent
// install from pairing the previous lockfile with a different dependency tree.
export default class ProjectStore {
	constructor(vm, control) {
		this.vm = vm;
		this.control = control;
	}

	url(id, action) {
		return "/" + this.control + "/project/" + id + "/" + action;
	}

	async restore(id, type, mountPoint, digest) {
		const response = await fetch(this.url(id, type));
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
			const response = await fetch(this.url(id, type), {
				method: "POST",
				headers: { "X-Acode-Size": String(body.length), "X-Acode-Offset": String(offset) },
				body: body.subarray(offset, offset + chunk),
			});
			if (!response.ok) throw new Error("Could not persist browser " + type + " (HTTP " + response.status + ")");
		}
	}
}

async function checksum(bytes) {
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return btoa(String.fromCharCode(...new Uint8Array(hash)));
}
