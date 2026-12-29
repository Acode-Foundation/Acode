import JSZip from "jszip";
import { expect, it, vi } from "vitest";
import loadPluginInstaller, {
	joinUrl as join,
} from "../helpers/loadPluginInstaller";

it("installs a dependency that has its own dependency", async () => {
	const fixture = await setup();
	await fixture.install("file:///parent.zip");
	expect(fixture.confirm.mock.calls[0][1]).toBe("Needs Nested, Direct");
	expect(fixture.downloads).toEqual(["nested", "direct"]);
	expect(fixture.loaded.mock.calls).toEqual([
		["nested", true],
		["direct", true],
		["parent", true],
	]);
});

it("reports each installed plugin, also when the parent fails", async () => {
	const fixture = await setup();
	const installed = [];
	fixture.onPluginInstalled((id) => installed.push(id));
	fixture.loaded.mockImplementation(async (id) => {
		if (id === "parent") throw new Error("broken");
	});
	await expect(fixture.install("file:///parent.zip")).rejects.toThrow("broken");
	expect(installed).toEqual(["nested", "direct"]);

	await fixture.install("file:///other.zip");
	expect(installed).toEqual(["nested", "direct", "other"]);
});

it("installs a dependency whose own dependency is already up to date", async () => {
	const fixture = await setup({ installedNestedVersion: "1.0.0" });
	await fixture.install("file:///parent.zip");
	expect(fixture.confirm.mock.calls[0][1]).toBe("Needs Direct");
	expect(fixture.downloads).toEqual(["direct"]);
	expect(fixture.loaded.mock.calls).toEqual([
		["direct", true],
		["parent", true],
	]);
});

it("installs and loads a dependency once for two parents", async () => {
	const fixture = await setup();
	const events = [];
	let finishLoading;
	fixture.loaded.mockImplementation(async (id) => {
		events.push(`load ${id}`);
		if (id === "nested") {
			await new Promise((resolve) => {
				finishLoading = resolve;
			});
		}
		events.push(`loaded ${id}`);
	});
	const installs = [
		fixture.install("file:///parent.zip"),
		fixture.install("file:///other.zip"),
	];
	await vi.waitFor(() => expect(finishLoading).toBeDefined());
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(events).toEqual(["load nested"]);
	finishLoading();
	await Promise.all(installs);
	expect(fixture.downloads).toEqual(["nested", "direct"]);
	expect(events.filter((event) => event === "loaded direct")).toHaveLength(1);
	for (const parent of ["parent", "other"]) {
		expect(events.indexOf(`load ${parent}`)).toBeGreaterThan(
			events.indexOf("loaded direct"),
		);
	}
});

it("shows a shared dependency under the install that downloads it", async () => {
	const fixture = await setup();
	const sources = ["file:///parent.zip", "file:///other.zip"];
	const answers = [];
	fixture.confirm.mockImplementation(
		() => new Promise((resolve) => answers.push(resolve)),
	);
	let owners;
	fixture.loaded.mockImplementationOnce(async () => {
		await new Promise((resolve) => setTimeout(resolve, 50));
		owners = sources.filter((source) =>
			fixture.getActiveInstall(source).isInstalling("nested"),
		);
	});
	const installs = sources.map((source) => fixture.install(source));
	await vi.waitFor(() => expect(answers).toHaveLength(2));
	for (const answer of answers) answer(true);
	await Promise.all(installs);
	expect(owners).toHaveLength(1);
});

it("installs an unfinished dependency again", async () => {
	const fixture = await setup();
	fixture.files.set("file:///plugins/nested", null);
	fixture.files.set("file:///plugins/nested/main.js", "half");
	await fixture.install("file:///parent.zip");
	expect(fixture.downloads).toEqual(["nested", "direct"]);
	expect(fixture.files.get("file:///plugins/nested/main.js")).not.toBe("half");
});

it("installs a shared dependency itself when the first parent failed to", async () => {
	const fixture = await setup();
	fixture.loaded.mockImplementationOnce(async () => {
		throw new Error("broken");
	});
	const results = await Promise.allSettled([
		fixture.install("file:///parent.zip"),
		fixture.install("file:///other.zip"),
	]);
	expect(results.map(({ status }) => status).sort()).toEqual([
		"fulfilled",
		"rejected",
	]);
	expect(fixture.downloads).toEqual(["nested", "nested", "direct"]);
});

it("cannot be cancelled while a dependency is written or loaded", async () => {
	const fixture = await setup();
	const cancellable = [];
	fixture.loaded.mockImplementation(async (id) => {
		const install = fixture.getActiveInstall("file:///parent.zip");
		cancellable.push([id, install.canCancel]);
		install.cancel();
	});
	fixture.onDownload((id) => {
		const install = fixture.getActiveInstall("file:///parent.zip");
		cancellable.push([`download ${id}`, install.canCancel]);
	});
	await fixture.install("file:///parent.zip");
	expect(cancellable).toEqual([
		["download nested", true],
		["nested", false],
		["download direct", true],
		["direct", false],
		["parent", false],
	]);
});

it("keeps a finished dependency when the next download is cancelled", async () => {
	const fixture = await setup();
	fixture.onDownload((id) => {
		if (id === "direct") {
			fixture.getActiveInstall("file:///parent.zip").cancel();
		}
	});
	await expect(fixture.install("file:///parent.zip")).rejects.toMatchObject({
		code: 0,
	});
	expect(fixture.loaded.mock.calls).toEqual([["nested", true]]);
	expect(fixture.files.has("file:///plugins/nested/plugin.json")).toBe(true);
	expect(fixture.files.has("file:///plugins/direct")).toBe(false);
	expect(fixture.files.has("file:///plugins/parent")).toBe(false);
});

it.each([
	undefined,
	"1.0.0",
])("keeps its dependencies until it ends, with nested %s installed before", async (installedNestedVersion) => {
	const fixture = await setup({ installedNestedVersion });
	const kept = [];
	const check = (step) => {
		kept.push([
			step,
			fixture.isNeededByInstall("nested"),
			fixture.isNeededByInstall("direct"),
		]);
	};
	fixture.onDownload((id) => {
		if (id === "direct") check("download direct");
	});
	fixture.loaded.mockImplementation(async (id) => {
		if (id === "parent") check("load parent");
	});
	await fixture.install("file:///parent.zip");
	expect(kept).toEqual([
		["download direct", true, true],
		["load parent", true, true],
	]);
	expect(fixture.isNeededByInstall("nested")).toBe(false);
});

it("lets go of its dependencies when it is cancelled", async () => {
	const fixture = await setup();
	fixture.onDownload((id) => {
		if (id === "direct") {
			fixture.getActiveInstall("file:///parent.zip").cancel();
		}
	});
	await expect(fixture.install("file:///parent.zip")).rejects.toMatchObject({
		code: 0,
	});
	expect(fixture.isNeededByInstall("nested")).toBe(false);
});

it.each([
	100,
	"9,666.68",
])("doesn't sell a dependency for %s that is linked to the account", async (price) => {
	const fixture = await setup({
		platformId: "android",
		nested: { price, sku: "nested", owned: true },
	});
	await fixture.install("file:///parent.zip");
	expect(fixture.purchase).not.toHaveBeenCalled();
	expect(fixture.downloads).toEqual(["nested", "direct"]);
});

it.each([
	100,
	"9,666.68",
])("sells a dependency for %s that nobody bought yet", async (price) => {
	const fixture = await setup({
		platformId: "android",
		nested: { price, sku: "nested", owned: false },
	});
	await expect(fixture.install("file:///parent.zip")).rejects.toBe("cancelled");
	expect(fixture.purchase).toHaveBeenCalledWith("nested");
	expect(fixture.downloads).toEqual([]);
});

async function setup({ installedNestedVersion, platformId, nested } = {}) {
	const manifests = {
		direct: {
			id: "direct",
			name: "Direct",
			main: "main.js",
			version: "1.0.0",
			price: 0,
			dependencies: ["nested"],
		},
		nested: {
			id: "nested",
			name: "Nested",
			main: "main.js",
			version: "1.0.0",
			price: 0,
			...nested,
		},
	};
	const pluginZip = async (manifest) => {
		const zip = new JSZip();
		zip.file("plugin.json", JSON.stringify(manifest));
		zip.file("main.js", "");
		return zip.generateAsync({ type: "uint8array" });
	};
	const files = new Map([["file:///plugins", null]]);
	for (const id of ["parent", "other"]) {
		files.set(
			`file:///${id}.zip`,
			await pluginZip({ id, main: "main.js", dependencies: ["direct"] }),
		);
	}
	if (installedNestedVersion) {
		files.set("file:///plugins/nested", null);
		files.set(
			"file:///plugins/nested/plugin.json",
			JSON.stringify({ id: "nested", version: installedNestedVersion }),
		);
	}
	const downloads = [];
	let notifyDownload = () => {};
	const fsOperation = (...parts) => {
		const url = join(...parts);
		return {
			exists: async () => files.has(url),
			readFile: async (encoding) => {
				const api = "https://fixture.invalid/plugin/";
				if (url.startsWith(`${api}download/`)) {
					const id = url.slice(`${api}download/`.length).split("?")[0];
					downloads.push(id);
					notifyDownload(id);
					if (!manifests[id]) throw new Error(`404 ${url}`);
					return pluginZip(manifests[id]);
				}
				if (url.startsWith(api)) return manifests[url.slice(api.length)];
				if (!files.has(url)) throw new Error(`Missing fixture: ${url}`);
				const data = files.get(url);
				return encoding === "json" ? JSON.parse(data) : data;
			},
			createDirectory: async (name) => files.set(join(url, name), null),
			createFile: async (name) => files.set(join(url, name), ""),
			writeFile: async (data) => files.set(url, data),
			delete: async () => {
				for (const path of files.keys())
					if (path.startsWith(url)) files.delete(path);
			},
			lsDir: async () => [],
		};
	};
	const confirm = vi.fn(async () => true);
	const loaded = vi.fn();
	const purchase = vi.fn();
	const {
		installPlugin: install,
		getActiveInstall,
		isNeededByInstall,
		onPluginInstalled,
	} = loadPluginInstaller({
		platformId,
		fileSystem: fsOperation,
		confirm,
		loadPlugin: loaded,
		isVersionGreater: (a, b) => a > b,
		helpers: {
			checkAPIStatus: async () => true,
			promisify: (action, ...args) =>
				new Promise((resolve, reject) =>
					action(...args.flat(), resolve, reject),
				),
		},
		globals: {
			iap: {
				getProducts: (id, resolve) => resolve([{ productId: id }]),
				getPurchases: (resolve) => resolve([]),
				setPurchaseUpdatedListener() {},
				purchase(id, _resolve, reject) {
					purchase(id);
					reject("cancelled");
				},
			},
		},
	});
	const onDownload = (listener) => {
		notifyDownload = listener;
	};
	return {
		install,
		confirm,
		downloads,
		files,
		getActiveInstall,
		isNeededByInstall,
		loaded,
		onDownload,
		onPluginInstalled,
		purchase,
	};
}
