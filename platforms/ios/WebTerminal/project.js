import ProjectStore from "./store.js";

const lockfile = "package-lock.json";
// Only isolate a substituted package, not an explicit dependency on its replacement.
const replacements = new Map([
	["esbuild", "esbuild-wasm"], ["rollup", "@rollup/wasm-node"],
	["lightningcss", "lightningcss-wasm"], ["bcrypt", "bcryptjs"],
]);

export default class Project {
	versions = {};
	local = new Map();
	folders = new Set();
	active = new Set();
	restored = false;
	packagesRestored = false;

	constructor(vm, cwd, control, key, eviction) {
		this.eviction = eviction;
		this.pending = Promise.resolve();
		this.key = key;
		this.cacheDir = "/tmp/acode-npm-" + key;
		this.vm = vm;
		this.cwd = cwd.replace(/\/$/, "");
		this.store = new ProjectStore(vm, control);
	}

	open(id, needsPackages) {
		this.active.add(id);
		this.pending = this.pending.catch(() => {}).then(async () => {
			if (!this.restored) {
				// The VM can still hold a parent or child project from an earlier cd.
				await this.eviction;
				await this.vm.fs.rm(this.cwd, { force: true, recursive: true });
				await this.vm.fs.mkdir(this.cwd, { recursive: true });
				// A prior dependency restore may have failed after importing the files.
				// Never interpret an empty remount as a deletion of those files.
				this.local.clear();
				this.folders.clear();
				this.versions = {};
				this.browserLock = undefined;
				await this.exchange(id);
				await this.restoreModules(id);
				this.restored = true;
			} else await this.exchange(id);
			// Keep npm tarballs out of the ordinary node/server startup path.
			if (needsPackages && !this.packagesRestored) {
				await this.store.restore(id, "packages", this.cacheDir + "/_cacache");
				this.packagesRestored = true;
			}
		});
		return this.pending;
	}

	signature() {
		return JSON.stringify(["package.json", lockfile, "npm-shrinkwrap.json"].map(name => this.versions[name]));
	}

	async restoreModules(id) {
		const response = await this.store.request(id, "manifest");
		if (response.status === 404) return;
		if (!response.ok) throw new Error("Could not load browser dependencies");
		const manifest = await response.json().catch(() => null);
		if (manifest?.signature !== this.signature()) return;
		if (!await this.store.restore(id, "cache", this.cwd + "/node_modules", manifest.digest)) return;
		if (manifest.lock) {
			await this.vm.fs.writeFile(this.cwd + "/" + lockfile, manifest.lock);
			this.browserLock = manifest.lock;
			this.local.set(lockfile, await this.version(lockfile));
		}
	}

	save(id) {
		return this.store.save(id, this.cwd + "/node_modules", this.cacheDir + "/_cacache", {
			signature: this.signature(), lock: this.browserLock,
		});
	}

	close(id) {
		this.active.delete(id);
	}

	sync(id) {
		this.pending = this.pending.catch(() => {}).then(() => this.exchange(id));
		return this.pending;
	}

	// Watch notifications are batched and can arrive after process exit.
	// Reconcile metadata at command boundaries and transfer only changed bodies.
	async scan(directory = "", result = new Map(), depth = 0, folders = new Set()) {
		if (depth > 64) throw new Error("Project directory nesting exceeds 64 levels");
		const path = this.cwd + "/" + directory;
		const items = await this.vm.fs.readdir(path, { withFileTypes: true });
		for (const entry of items) {
			if (["node_modules", ".git", ".next", ".vite", ".cache", ".npm"].includes(entry.name)) continue;
			const name = directory + entry.name;
			if (entry.isDirectory()) {
				folders.add(name);
				await this.scan(name + "/", result, depth + 1, folders);
			} else if (entry.isFile()) {
				if (result.size >= 16000) throw new Error("Project exceeds 16000 files");
				result.set(name, await this.version(name));
			}
		}
		return result;
	}

	async version(name) {
		const stat = await this.vm.fs.stat(this.cwd + "/" + name);
		if (stat.size > 12 * 1024 * 1024) throw new Error("File exceeds 12 MiB. Use ACODE_LINUX=1.");
		return { revision: [stat.ino, stat.mtimeMs, stat.size].join("-"), size: stat.size };
	}

	async ensureUnchanged(name, current) {
		const exists = await this.vm.fs.exists(this.cwd + "/" + name);
		if ((exists ? (await this.version(name)).revision : undefined) !== current.get(name)?.revision) {
			throw new Error("Concurrent file change while importing " + name);
		}
	}

	// Each job authenticates with its own id, which Swift may already have retired for another job.
	async exchange(id) {
		if (!this.active.has(id)) return;
		const writes = Object.create(null);
		const folders = new Set();
		const current = this.restored ? await this.scan("", new Map(), 0, folders) : new Map();
		// Folders have no revision, so reconcile them against the last agreed set.
		const mkdir = [...folders].filter((name) => !this.folders.has(name));
		const rmdir = [...this.folders].filter((name) => !folders.has(name));
		let changedBytes = 0;
		for (const [name, version] of current) {
			if (this.local.get(name)?.revision !== version.revision) {
				changedBytes += version.size;
				if (changedBytes > 32 * 1024 * 1024) throw new Error("Project changes exceed 32 MiB");
				const bytes = await this.vm.fs.readFile(this.cwd + "/" + name);
				if (name === lockfile) {
					const text = new TextDecoder().decode(bytes);
					this.browserLock = hasSubstitutions(text) ? text : undefined;
					if (this.browserLock) continue;
				}
				writes[name] = encodeBytes(bytes);
			}
		}
		for (const name of this.local.keys()) {
			if (current.has(name)) continue;
			if (name === lockfile && this.browserLock) {
				this.browserLock = undefined;
				continue;
			}
			writes[name] = "-";
		}
		const response = await this.store.request(id, "sync", {
			method: "POST",
			body: JSON.stringify({ versions: this.versions, writes, mkdir, rmdir }),
		});
		if (response.status === 409) throw new Error("Concurrent project edit. Open a new terminal to reload files.");
		if (!response.ok) throw new Error("Project sync failed (HTTP " + response.status + ")");
		const { files, versions, directories = [] } = await response.json();
		if (versions[lockfile] !== this.versions[lockfile]) this.browserLock = undefined;
		for (const name of Object.keys(this.versions)) {
			if (Object.hasOwn(versions, name) || writes[name] === "-") continue;
			await this.ensureUnchanged(name, current);
			await this.vm.fs.rm(this.cwd + "/" + name, { force: true, recursive: false });
			current.delete(name);
		}
		const disk = new Set(directories);
		for (const name of directories) {
			if (!folders.has(name)) await this.vm.fs.mkdir(this.cwd + "/" + name, { recursive: true });
		}
		// A folder removed outside the VM goes only once it is empty here too.
		for (const name of [...folders].filter((name) => this.folders.has(name) && !disk.has(name)).sort().reverse()) {
			try {
				await this.vm.fs.rm(this.cwd + "/" + name, { recursive: false });
			} catch {}
		}
		for (const [name, data] of Object.entries(files)) {
			await this.ensureUnchanged(name, current);
			await this.vm.fs.writeFile(this.cwd + "/" + name, decodeBytes(data));
			current.set(name, await this.version(name));
		}
		this.versions = versions;
		this.local = current;
		this.folders = disk;
	}
}

function hasSubstitutions(text) {
	const packages = JSON.parse(text).packages ?? {};
	return Object.entries(packages).some(([path, entry]) => {
		const target = replacements.get(path.split("/").at(-1));
		return target && (entry.name === target || entry.resolved?.includes("/" + target + "/-/"));
	});
}

export function decodeBytes(data) {
	return Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
}

function encodeBytes(bytes) {
	let text = "";
	for (let i = 0; i < bytes.length; i += 16384) {
		text += String.fromCharCode(...bytes.subarray(i, i + 16384));
	}
	return btoa(text);
}
