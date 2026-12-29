import JSZip from "jszip";
import { expect, it, vi } from "vitest";
import loadPluginInstaller, { joinUrl } from "../helpers/loadPluginInstaller";

const REMOTE_URL = "https://remote.invalid/plugin.zip";

it("fills one bar with the download and then the written files", async () => {
	const fixture = await setup();
	await fixture.installPlugin("fixture", "Fixture");
	expect(fixture.updates).toEqual([
		["active", "installing", null, ""],
		["active", "downloading...", null, ""],
		["active", "downloading...", 30, "30%"],
		["active", "downloading...", 60, "60%"],
		["active", "installing", 60, "60%"],
		["active", "installing", 60, "60%"],
		["active", "installing", 96, "96%"],
		["installed", "installing", 96, "96%"],
	]);
	expect(fixture.getActiveInstall("fixture")).toBeUndefined();
});

it("never moves the bar back, also with dependencies", async () => {
	const fixture = await setup({
		manifest: { dependencies: ["dependency", "other"] },
	});
	await fixture.installPlugin("fixture");
	const percents = fixture.updates
		.map(([, , percent]) => percent)
		.filter((percent) => percent !== null);
	expect(percents).toEqual(percents.toSorted((a, b) => a - b));
	expect(new Set(percents).size).toBeGreaterThan(6);
	expect(percents.at(-1)).toBeLessThan(100);
	expect(fixture.updates.at(-1)[0]).toBe("installed");
});

it("writes the manifest last, so an interrupted install does not count", async () => {
	const fixture = await setup();
	const written = [];
	const set = fixture.files.set.bind(fixture.files);
	fixture.files.set = (url, data) => {
		if (data) written.push(url);
		return set(url, data);
	};
	await fixture.installPlugin("fixture");
	expect(written.length).toBeGreaterThan(1);
	expect(written.at(-1)).toBe("file:///plugins/fixture/plugin.json");
});

it("shares one install between repeated requests", async () => {
	const fixture = await setup();
	const first = fixture.installPlugin("fixture");
	expect(fixture.installPlugin("fixture")).toBe(first);
	await first;
	expect(fixture.read).toHaveBeenCalledOnce();
});

it("finishes the install when a view fails to update", async () => {
	const fixture = await setup();
	const logError = vi.spyOn(console, "error").mockImplementation(() => {});
	fixture.onInstallChange(() => {
		throw new Error("view failed");
	});
	await fixture.installPlugin("fixture");
	expect(fixture.updates.at(-1)[0]).toBe("installed");
	expect(logError).toHaveBeenCalled();
	logError.mockRestore();
});

it("reports a plugin error that mentions cancelling as a failure", async () => {
	const fixture = await setup({
		loadPlugin: async () => {
			throw new Error("cancelIdleCallback is not a function");
		},
	});
	await expect(fixture.installPlugin("fixture")).rejects.toThrow("cancelIdle");
	expect(fixture.updates.at(-1)[0]).toBe("failed");
});

it("reports a browser error from the plugin as a failure", async () => {
	const error = new DOMException("Clipboard blocked", "NotAllowedError");
	const fixture = await setup({
		loadPlugin: async () => {
			throw error;
		},
	});
	await expect(fixture.installPlugin("fixture")).rejects.toBe(error);
	expect(error.code).toBe(0);
	expect(fixture.updates.at(-1)[0]).toBe("failed");
	expect(fixture.isInstallCancelled(error)).toBe(false);
	expect(fixture.isInstallCancelled(fixture.createCancelledError())).toBe(true);
});

it("writes a plugin's directory for one install at a time", async () => {
	const { lockPluginDirectory } = await setup();
	const order = [];
	const unlockFirst = await lockPluginDirectory("shared");
	const second = lockPluginDirectory("shared").then((unlock) => {
		order.push("second");
		unlock();
	});
	(await lockPluginDirectory("other"))();
	order.push("first");
	unlockFirst();
	await second;
	expect(order).toEqual(["first", "second"]);
});

it("cancels a download without touching the installed version", async () => {
	const fixture = await setup({ installed: true });
	fixture.read.mockImplementation(
		(progress, signal) =>
			new Promise((resolve, reject) => {
				signal.addEventListener("abort", () => reject(null));
				progress(1, 2);
				fixture.getActiveInstall("fixture").cancel();
			}),
	);
	await expect(fixture.installPlugin("fixture")).rejects.toMatchObject({
		code: 0,
	});
	expect(fixture.updates.at(-1)[0]).toBe("cancelled");
	expect(fixture.files.get("file:///plugins/fixture/main.js")).toBe("old");
	expect(fixture.loadPlugin).not.toHaveBeenCalled();
});

it("ends at once when cancelled, even if the download can't be aborted", async () => {
	const fixture = await setup();
	let finishDownload;
	const { promise, resolve } = Promise.withResolvers();
	fixture.read.mockImplementation((progress) => {
		progress(1, 2);
		resolve();
		return new Promise((done) => {
			finishDownload = done;
		});
	});
	const finished = fixture.installPlugin("fixture");
	await promise;
	fixture.getActiveInstall("fixture").cancel();
	await expect(finished).rejects.toMatchObject({ code: 0 });

	finishDownload(new ArrayBuffer(8));
	await new Promise((done) => setTimeout(done, 20));
	expect(fixture.files.has("file:///plugins/fixture/plugin.json")).toBe(false);
	expect(fixture.loadPlugin).not.toHaveBeenCalled();
	expect(fixture.updates.at(-1)[0]).toBe("cancelled");
});

it("cannot be cancelled once files are being written", async () => {
	const fixture = await setup();
	const cancelWhileWriting = vi.fn((install) => install.cancel());
	fixture.onInstallChange((install) => {
		if (install.message === "installing" && install.percent > 60) {
			cancelWhileWriting(install);
		}
	});
	await fixture.installPlugin("fixture");
	expect(cancelWhileWriting).toHaveBeenCalled();
	expect(fixture.updates.at(-1)[0]).toBe("installed");
});

it.each([
	["a dropped connection", null, "error-network"],
	["a server error", '{"error":"Not allowed"}', "Not allowed"],
])("keeps the installed version after %s", async (name, reason, message) => {
	const fixture = await setup({ installed: true });
	fixture.read.mockRejectedValue(reason);
	await expect(fixture.installPlugin("fixture")).rejects.toThrow(message);
	expect(fixture.updates.at(-1)[0]).toBe("failed");
	expect(fixture.files.get("file:///plugins/fixture/main.js")).toBe("old");
});

it("treats declined dependencies as a cancelled install", async () => {
	const fixture = await setup({
		manifest: { dependencies: ["dependency"] },
		confirm: async () => false,
	});
	await expect(fixture.installPlugin("fixture")).rejects.toMatchObject({
		code: 0,
	});
	expect(fixture.updates.at(-1)[0]).toBe("cancelled");
	expect(fixture.files.has("file:///plugins/fixture/main.js")).toBe(false);
});

it("does not ask about an empty dependency list", async () => {
	const confirm = vi.fn();
	const fixture = await setup({ manifest: { dependencies: [] }, confirm });
	await fixture.installPlugin("fixture");
	expect(confirm).not.toHaveBeenCalled();
	expect(fixture.updates.at(-1)[0]).toBe("installed");
});

it("streams remote archives on iOS with their progress", async () => {
	const fixture = await setup();
	fixture.httpStream.mockResolvedValue(
		new Response(fixture.archive, {
			headers: { "Content-Length": fixture.archive.byteLength },
		}),
	);
	await fixture.installPlugin(REMOTE_URL);
	expect(fixture.updates).toContainEqual([
		"active",
		"downloading...",
		60,
		"60%",
	]);
	expect(
		JSON.parse(fixture.files.get("file:///plugins/fixture/plugin.json")).source,
	).toBe(REMOTE_URL);
});

it("ignores the length of an encoded remote archive", async () => {
	const fixture = await setup();
	fixture.httpStream.mockResolvedValue(
		new Response(fixture.archive, {
			headers: { "Content-Length": 10, "Content-Encoding": "gzip" },
		}),
	);
	await fixture.installPlugin(REMOTE_URL);
	expect(fixture.updates).toContainEqual([
		"active",
		"downloading...",
		null,
		"0.0 MB",
	]);
	expect(fixture.updates.at(-1)).toEqual([
		"installed",
		"installing",
		90,
		"90%",
	]);
});

it("reports the status of a failed remote download", async () => {
	const fixture = await setup();
	const cancel = vi.fn();
	fixture.httpStream.mockResolvedValue(
		new Response(new ReadableStream({ cancel }), { status: 404 }),
	);
	await expect(fixture.installPlugin(REMOTE_URL)).rejects.toThrow("HTTP 404");
	expect(cancel).toHaveBeenCalledOnce();
});

async function setup({
	installed = false,
	manifest,
	confirm,
	loadPlugin = vi.fn(),
} = {}) {
	const zip = new JSZip();
	zip.file(
		"plugin.json",
		JSON.stringify({ id: "fixture", main: "main.js", ...manifest }),
	);
	zip.file("main.js", "new");
	zip.file("icon.png", "icon");
	const archive = await zip.generateAsync({ type: "uint8array" });
	const files = new Map([["file:///plugins", null]]);
	if (installed) {
		files.set("file:///plugins/fixture", null);
		files.set("file:///plugins/fixture/main.js", "old");
	}
	const read = vi.fn(async (progress) => {
		progress(archive.byteLength / 2, archive.byteLength);
		progress(archive.byteLength, archive.byteLength);
		return archive;
	});
	const fileSystem = (...parts) => {
		const url = joinUrl(...parts);
		return {
			exists: async () => files.has(url),
			async readFile(encoding, progress, headers, signal) {
				if (url.includes("/plugin/download/")) return read(progress, signal);
				return { id: "dependency", name: "Dependency", version: "1.0.0" };
			},
			createDirectory: async (name) => files.set(joinUrl(url, name), null),
			createFile: async (name) => files.set(joinUrl(url, name), ""),
			writeFile: async (data) => files.set(url, data),
			delete: async () => {
				for (const path of files.keys())
					if (path.startsWith(url)) files.delete(path);
			},
			lsDir: async () => [],
		};
	};
	const httpStream = vi.fn();
	const installer = loadPluginInstaller({
		fileSystem,
		confirm,
		loadPlugin,
		system: { httpStream },
	});
	const updates = [];
	installer.onInstallChange(({ status, message, percent, progressText }) =>
		updates.push([status, message, percent, progressText]),
	);
	return {
		...installer,
		archive,
		files,
		httpStream,
		loadPlugin,
		read,
		updates,
	};
}
