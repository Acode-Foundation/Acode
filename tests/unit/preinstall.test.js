import { createHash } from "node:crypto";
import { Storage } from "happy-dom";
import JSZip from "jszip";
import installPlugin from "lib/installPlugin";
import loadPlugins, {
	LOADED_PLUGINS,
	loadPluginWithTimeout,
	onPluginLoadCallback,
	onPluginsLoadCompleteCallback,
	setPluginEnabled,
} from "lib/loadPlugins";
import { pendingSwaps, recoverPluginSwaps } from "lib/pluginStorage";
import { startPreinstalls } from "lib/preinstall";
import {
	isPreinstalled,
	needsSync,
	readState,
	receiptFile,
	setupDefaults,
	takeManualControl,
	updateState,
	withPluginLock,
} from "lib/preinstall/state";
import { recover } from "lib/preinstall/storage";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { filesystem as fakeFiles } from "../helpers/pluginFiles";

const { files, load, disabled, download, writes, moves } = vi.hoisted(() => ({
	files: new Map(),
	load: vi.fn(),
	download: vi.fn(),
	writes: vi.fn(),
	moves: vi.fn(),
	disabled: {},
}));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/loader", () => ({
	default: { create: () => ({ show() {}, destroy() {} }) },
}));
vi.mock("handlers/purchase", () => ({ default: vi.fn() }));
vi.mock("utils/helpers", () => ({ default: {} }));
vi.mock("lib/platform", () => ({ default: {} }));
vi.mock("lib/settings", () => ({
	default: {
		value: { pluginsDisabled: disabled },
		async update({ pluginsDisabled }) {
			for (const id of Object.keys(disabled)) delete disabled[id];
			Object.assign(disabled, pluginsDisabled);
		},
	},
}));
vi.mock("lib/loadPlugin", () => ({ default: load }));
vi.mock("lib/fileTypeHandler", () => ({ default: {} }));
vi.mock("fileSystem", () => ({
	default: (...parts) => filesystem(parts.join("/")),
}));
const ai = "acode.ai.agent";
const academy = "io.foxbiz.acode_academy";
let releases;
let registry;
let online;
let sent;
let bundled;
let newest;

beforeEach(async () => {
	files.clear();
	LOADED_PLUGINS.clear();
	delete disabled[ai];
	delete disabled[academy];
	online = { onLine: true };
	sent = [];
	vi.stubGlobal("localStorage", new Storage());
	vi.stubGlobal("navigator", online);
	resetWebViewEvents();
	vi.stubGlobal("acode", {
		unmountPlugin: vi.fn(),
		[onPluginLoadCallback]: vi.fn(),
		[onPluginsLoadCompleteCallback]: vi.fn(),
	});
	vi.stubGlobal("toast", vi.fn());
	vi.stubGlobal("DATA_STORAGE", "file:///data");
	vi.stubGlobal("PLUGIN_DIR", "file:///data/plugins");
	vi.stubGlobal("BuildInfo", {
		versionCode: 1029,
		packageName: "com.foxdebug.acodefree",
	});
	vi.stubGlobal("device", { uuid: "test-device", version: "15" });
	vi.stubGlobal("strings", {});
	files.set(PLUGIN_DIR, null);
	writes.mockReset();
	moves.mockReset();
	bundled = await Promise.all([fixture(ai), fixture(academy)]);
	newest = await fixture(ai, "2.0.0");
	releases = bundled.map(({ pin }) => pin);
	registry = [newest.pin, releases[1]];
	download.mockReset().mockResolvedValue(newest.bytes);
	vi.stubGlobal("__PREINSTALLED_PLUGINS__", releases);
	vi.stubGlobal("fetch", vi.fn(transport));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	load.mockReset().mockImplementation(async (id, manual) => {
		if (manual) return;
		expect(isPreinstalled(id)).toBe(true);
		return installed(id);
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it("requests one catalog, fetches only newer code, and credits each activation once", async () => {
	await launch();
	expect(installed(ai).version).toBe("2.0.0");
	expect(installed(academy).version).toBe("1.0.0");
	expect(sent).toHaveLength(2);
	expect(new Set(sent.map((item) => item.receipt)).size).toBe(2);
	expect(releases.some(needsSync)).toBe(false);
	const requests = fetch.mock.calls
		.map(([arg]) => arg)
		.filter((arg) => arg instanceof Request);
	expect(requests.filter((req) => req.url.endsWith("/manifest"))).toHaveLength(
		1,
	);
	expect(requests.filter((req) => req.url.includes("/download/"))).toHaveLength(
		1,
	);
	expect(
		requests.every(
			(req) => req.credentials === "omit" && !req.url.includes("?"),
		),
	).toBe(true);
	await launch();
	expect(sent).toHaveLength(2);
	expect(load).toHaveBeenCalledTimes(2);
});

it("retries an offline receipt after a lost response and activates a staged update only on restart", async () => {
	online.onLine = false;
	await launch();
	expect(sent).toEqual([]);
	expect(installed(ai).version).toBe("1.0.0");
	const receipt = readState(ai).receipt;
	online.onLine = true;
	fetch.mockImplementation(async (arg) => {
		const result = await transport(arg);
		if (arg.url?.endsWith("/preinstall")) throw Error("lost reply");
		return result;
	});
	window.dispatchEvent(new Event("online"));
	document.dispatchEvent(new Event("resume"));
	await vi.waitFor(() => expect(sent).toHaveLength(2));
	expect(readState(ai).reported).toBeUndefined();
	expect(readState(ai).staged).toBe("2.0.0");
	expect(installed(ai).version).toBe("1.0.0");
	fetch.mockImplementation(transport);
	document.dispatchEvent(new Event("resume"));
	await vi.waitFor(() => expect(readState(ai).reported).toBe(true));
	expect(
		sent.filter((item) => item.id === ai).map((item) => item.receipt),
	).toEqual([receipt, receipt]);
	await recover(ai);
	await loadPluginWithTimeout(ai);
	expect(installed(ai).version).toBe("2.0.0");
	expect(readState(ai).receipt).toBe(receipt);
	expect(releases.some(needsSync)).toBe(false);
});

it.each([
	"publisher",
	"checksum",
	"incompatible",
	"corrupt",
	"wrong id",
])("falls back silently on %s", async (reason) => {
	if (reason === "publisher") registry[0] = { ...newest.pin, publisher: "999" };
	if (reason === "checksum")
		registry[0] = { ...newest.pin, sha256: "0".repeat(64) };
	if (reason === "incompatible") newest = await fixture(ai, "2.0.0", 2000);
	if (reason === "corrupt") newest.bytes = Buffer.from("broken");
	if (reason === "wrong id") newest = await fixture("another", "2.0.0");
	if (["wrong id", "incompatible"].includes(reason))
		registry[0] = { ...registry[0], sha256: newest.pin.sha256 };
	await launch();
	expect(installed(ai).version).toBe("1.0.0");
	expect(sent).toHaveLength(2);
	expect(readState(ai).catchUp).toBe(false);
});

it("retries an actual download outage but finishes catch-up when an approved catalog omits the plugin", async () => {
	fetch.mockImplementation((req) =>
		req.url?.includes("/download/")
			? Promise.resolve(new Response(null, { status: 503 }))
			: transport(req),
	);
	await launch();
	expect(readState(ai).catchUp).toBe(true);
	registry = [releases[1]];
	document.dispatchEvent(new Event("resume"));
	await vi.waitFor(() => expect(readState(ai).catchUp).toBe(false));
	const requests = fetch.mock.calls.length;
	document.dispatchEvent(new Event("resume"));
	await launch();
	expect(fetch).toHaveBeenCalledTimes(requests);
	expect(sent).toHaveLength(2);
});

it("falls back after a five second deadline even on a stuck transport", async () => {
	vi.useFakeTimers();
	fetch.mockImplementation((arg) =>
		arg.url?.endsWith("/manifest") ? new Promise(() => {}) : transport(arg),
	);
	const pending = launch();
	await vi.advanceTimersByTimeAsync(4999);
	expect(load).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
	await pending;
	expect(installed(ai).version).toBe("1.0.0");
});

it("does not opt in existing users or reinstall removed or manually replaced plugins", async () => {
	localStorage.setItem("versionCode", "1028");
	await launch();
	expect(fetch).not.toHaveBeenCalled();
	localStorage.clear();
	online.onLine = false;
	await launch();
	const receipt = readState(ai).receipt;
	await withPluginLock(ai, () => takeManualControl(ai));
	await filesystem(`${PLUGIN_DIR}/${ai}`).delete();
	disabled[academy] = true;
	online.onLine = true;
	await launch();
	expect(files.has(`${PLUGIN_DIR}/${ai}`)).toBe(false);
	expect(readState(ai).receipt).toBe(receipt);
	expect(sent).toHaveLength(2);
	expect(load).toHaveBeenCalledTimes(2);
	expect(readState(academy).catchUp).toBe(false);
});

it("recovers a complete staged directory and never credits failed activation", async () => {
	registry = releases;
	load.mockRejectedValueOnce(Error("broken"));
	await launch();
	expect(sent).toHaveLength(1);
	const id = load.mock.calls[0][0];
	expect(readState(id).receipt).toBeUndefined();
	await filesystem(`${PLUGIN_DIR}/${id}`).moveTo(
		`${DATA_STORAGE}/.preinstall-staging`,
	);
	const interrupted = `${DATA_STORAGE}/${receiptFile(id)}`;
	files.set(interrupted, '{"phase":"installed"');
	await recover(id);
	expect(files.has(interrupted)).toBe(false);
	await loadPluginWithTimeout(id);
	await vi.waitFor(() => expect(readState(id).reported).toBe(true));
	expect(readState(id).receipt).toMatch(/^[a-f0-9]{32}$/);
});

it("keeps a manual update made after reconnect during extraction", async () => {
	online.onLine = false;
	fetch.mockImplementation(async (req) => {
		if (!online.onLine) {
			online.onLine = true;
			window.dispatchEvent(new Event("online"));
		}
		return transport(req);
	});
	await launch();
	expect(readState(ai).staged).toBe("2.0.0");
	const receipt = readState(ai).receipt;
	await withPluginLock(ai, () => {
		takeManualControl(ai);
		files.set(
			`${PLUGIN_DIR}/${ai}/plugin.json`,
			JSON.stringify({ id: ai, version: "3.0.0" }),
		);
	});
	await recover(ai);
	expect(installed(ai).version).toBe("3.0.0");
	expect(files.has(`${DATA_STORAGE}/.preinstall-staging/${ai}`)).toBe(false);
	expect(readState(ai)).toMatchObject({
		receipt,
		reported: true,
		staged: null,
	});
	expect(sent).toHaveLength(2);
});

it("falls back when the downloaded plugin throws, crediting only the working bundle", async () => {
	const normal = load.getMockImplementation();
	load.mockImplementation(async (id) => {
		if (installed(id).version === "2.0.0") throw Error("init failed");
		return normal(id);
	});
	await launch();
	expect(installed(ai).version).toBe("1.0.0");
	expect(readState(ai)).toMatchObject({
		phase: "installed",
		version: "1.0.0",
		catchUp: false,
	});
	expect(disabled).toEqual({});
	expect(sent.filter((item) => item.id === ai)).toHaveLength(1);
});

it("restores a working bundle and its original receipt when catch-up fails during initialization", async () => {
	online.onLine = false;
	await launch();
	const receipt = readState(ai).receipt;
	online.onLine = true;
	window.dispatchEvent(new Event("online"));
	await vi.waitFor(() => expect(readState(ai).reported).toBe(true));
	await recover(ai);
	let duringActivation;
	load.mockImplementationOnce(async () => {
		duringActivation = {
			version: installed(ai).version,
			backup: files.has(`${DATA_STORAGE}/.plugin-backup/${ai}`),
		};
		throw Error("init failed");
	});
	await loadPluginWithTimeout(ai);
	expect(duringActivation).toEqual({ version: "2.0.0", backup: true });
	expect(installed(ai).version).toBe("1.0.0");
	expect(readState(ai)).toMatchObject({
		receipt,
		staged: null,
		version: "1.0.0",
	});
	expect(pendingSwaps.size).toBe(0);
	expect(disabled).toEqual({});
	expect(sent).toHaveLength(2);
});

it("serializes manual installation past the soft timeout without counting the download twice", async () => {
	vi.useFakeTimers();
	const wait = Promise.withResolvers();
	const normal = load.getMockImplementation();
	load.mockImplementation(async (id, manual) => {
		if (id === ai && !manual) await wait.promise;
		return normal(id, manual);
	});
	const running = launch();
	await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
	await vi.advanceTimersByTimeAsync(15000);
	await running;
	expect(readState(ai).phase).toBe("activating");
	const manual = installPlugin(ai);
	await vi.advanceTimersByTimeAsync(5);
	expect(download).not.toHaveBeenCalled();
	wait.resolve();
	await vi.waitFor(() => expect(readState(ai).reported).toBe(true));
	await vi.waitFor(() => expect(readState(ai).phase).toBe("manual"));
	await manual;
	expect(download).toHaveBeenCalledOnce();
	expect(download.mock.calls[0][0]).not.toContain("device=");
	expect(sent.filter((item) => item.id === ai)).toHaveLength(1);
});

it("waits for late registration and cleanup after timeout before activating the bundle", async () => {
	vi.useFakeTimers();
	const normal = load.getMockImplementation();
	const resume = Promise.withResolvers();
	const events = [];
	acode.unmountPlugin.mockImplementation(async (id) => {
		if (id !== ai) return;
		await new Promise((resolve) => setTimeout(resolve, 20));
		events.push("cleanup");
	});
	let candidate;
	load.mockImplementation(async (id, manual, signal) => {
		if (id !== ai) return normal(id, manual);
		if (installed(id).version === "1.0.0") {
			events.push("bundle");
			return normal(id, manual);
		}
		candidate = signal;
		await resume.promise;
		events.push("late registration");
		return normal(id, manual);
	});
	const running = launch();
	await vi.waitFor(() => expect(candidate).toBeDefined());
	await vi.advanceTimersByTimeAsync(15000);
	await running;
	expect(candidate.aborted).toBe(false);
	expect(readState(ai).receipt).toBeUndefined();
	await vi.advanceTimersByTimeAsync(45000);
	expect(candidate.aborted).toBe(true);
	expect(events).toEqual([]);
	expect(readState(ai).fallback).toBe(true);
	expect(installed(ai).version).toBe("2.0.0");
	resume.resolve();
	await vi.waitFor(() => expect(readState(ai).reported).toBe(true));
	expect(events).toEqual(["late registration", "cleanup", "bundle"]);
	expect(installed(ai).version).toBe("1.0.0");
	expect(sent.filter((item) => item.id === ai)).toHaveLength(1);
});

it("skips a timed-out remote initializer on the next launch if it never settled", async () => {
	const dir = `${PLUGIN_DIR}/${ai}`;
	const activation = { phase: "activating", version: "2.0.0", catchUp: false };
	files.set(dir, null);
	files.set(`${dir}/plugin.json`, JSON.stringify(newest.pin));
	files.set(`${dir}/.preinstall`, JSON.stringify(activation));
	updateState(ai, { ...activation, fallback: true });
	await recover(ai);
	await loadPluginWithTimeout(ai);
	expect(installed(ai).version).toBe("1.0.0");
	expect(readState(ai).receipt).toBeDefined();
	expect(load).toHaveBeenCalledOnce();
});

it("saves disable during activation and cleans up before a later enable can register", async () => {
	const resume = Promise.withResolvers();
	const normal = load.getMockImplementation();
	load.mockImplementation(async (id) => {
		if (id === ai) await resume.promise;
		return normal(id);
	});
	const launchTask = launch();
	await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
	const disabling = setPluginEnabled(ai, false);
	await vi.waitFor(() => expect(disabled[ai]).toBe(true));
	expect(acode.unmountPlugin).not.toHaveBeenCalled();
	resume.resolve();
	await Promise.all([launchTask, disabling]);
	expect(acode.unmountPlugin).toHaveBeenCalledExactlyOnceWith(ai);
	expect(LOADED_PLUGINS.has(ai)).toBe(false);
	expect(acode[onPluginLoadCallback]).not.toHaveBeenCalledWith(ai);
	expect(readState(ai).receipt).toBeUndefined();
	expect(sent.map((item) => item.id)).toEqual([academy]);
	await setPluginEnabled(ai, true);
	await vi.waitFor(() => expect(readState(ai).reported).toBe(true));
	expect(LOADED_PLUGINS.has(ai)).toBe(true);
	expect(disabled[ai]).toBeUndefined();
	expect(sent.map((item) => item.id)).toEqual([academy, ai]);
});

it("keeps the last disable when an earlier enable is still queued", async () => {
	await launch();
	const cleanup = Promise.withResolvers();
	acode.unmountPlugin.mockReturnValueOnce(cleanup.promise);
	const first = setPluginEnabled(ai, false);
	await vi.waitFor(() => expect(acode.unmountPlugin).toHaveBeenCalledWith(ai));
	const enable = setPluginEnabled(ai, true);
	const last = setPluginEnabled(ai, false);
	cleanup.resolve();
	await Promise.all([first, enable, last]);
	expect(disabled[ai]).toBe(true);
	expect(LOADED_PLUGINS.has(ai)).toBe(false);
	expect(sent).toHaveLength(2);
});

it("keeps the old directory across failed writes, failed initialization and an interrupted manual update", async () => {
	registry = releases;
	await launch();
	const before = readState(ai);
	writes.mockImplementationOnce(() => {
		throw Error("disk full");
	});
	await expect(installPlugin(ai)).rejects.toThrow("disk full");
	expect(installed(ai).version).toBe("1.0.0");
	load.mockRejectedValueOnce(Error("init failed"));
	await expect(installPlugin(ai)).rejects.toThrow("init failed");
	expect(installed(ai).version).toBe("1.0.0");
	expect(readState(ai)).toEqual(before);

	// Capture the on-disk state at the exact point a process could be killed.
	let interrupted;
	load.mockImplementationOnce(async () => {
		interrupted = new Map(files);
		throw Error("interrupted");
	});
	await expect(installPlugin(ai)).rejects.toThrow("interrupted");
	files.clear();
	for (const [key, value] of interrupted) files.set(key, value);

	expect(installed(ai).version).toBe("2.0.0");
	await recoverPluginSwaps();
	expect(installed(ai).version).toBe("1.0.0");
	expect(pendingSwaps.size).toBe(0);
});

it("discards a partial Android backup and retries an interrupted rollback before another replacement", async () => {
	registry = releases;
	await launch();
	const backup = `${DATA_STORAGE}/.plugin-backup/${ai}`;
	moves.mockImplementationOnce(() => {
		files.set(backup, null);
		throw Error("copy interrupted");
	});
	await expect(installPlugin(ai)).rejects.toThrow("copy interrupted");
	expect(installed(ai).version).toBe("1.0.0");
	expect(files.has(backup)).toBe(false);
	load.mockRejectedValueOnce(Error("init failed"));
	moves.mockImplementation((source) => {
		if (source === backup) throw Error("restore interrupted");
	});
	await expect(installPlugin(ai)).rejects.toThrow("restore interrupted");
	expect(files.has(backup)).toBe(true);
	expect(files.has(`${PLUGIN_DIR}/${ai}`)).toBe(false);
	await expect(installPlugin(ai)).rejects.toThrow("restore interrupted");
	moves.mockReset();
	await recoverPluginSwaps();
	expect(installed(ai).version).toBe("1.0.0");
	expect(pendingSwaps.size).toBe(0);
});

it("removes partial destinations on a failed first move and retries without extra receipts", async () => {
	moves.mockImplementationOnce((source) => {
		files.set(`${PLUGIN_DIR}/${source.split("/").at(-1)}`, null);
		throw Error("copy interrupted");
	});
	await launch();
	const failed = releases.find(({ id }) => !readState(id).receipt);
	expect(files.has(`${PLUGIN_DIR}/${failed.id}`)).toBe(false);
	expect(sent).toHaveLength(1);
	// Only the new WebView should receive retry events after a restart.
	resetWebViewEvents();
	await recover(failed.id);
	await launch();
	expect(sent).toHaveLength(2);
	expect(new Set(sent.map((item) => item.id)).size).toBe(2);
});

it("recovers after Android flushes only the pending WebView state without changing either receipt", async () => {
	await launch();
	const original = sent.map((item) => item.receipt).sort();
	for (const { id } of releases) {
		localStorage.setItem(
			"acode.preinstall." + id,
			JSON.stringify({ phase: "pending" }),
		);
	}
	await loadPlugins(true);
	expect(toast).not.toHaveBeenCalled();
	for (const { id } of releases) {
		await recover(id);
		expect(isPreinstalled(id)).toBe(true);
	}
	await launch();
	expect(
		sent
			.slice(2)
			.map((item) => item.receipt)
			.sort(),
	).toEqual(original);
	expect(load).toHaveBeenCalledTimes(2);
});

function resetWebViewEvents() {
	vi.stubGlobal("window", new EventTarget());
	vi.stubGlobal(
		"document",
		Object.assign(new EventTarget(), { getElementById: () => null }),
	);
}

async function launch() {
	setupDefaults(releases);
	localStorage.setItem("versionCode", "1029");
	await startPreinstalls(releases);
}

function installed(id) {
	return JSON.parse(files.get(`${PLUGIN_DIR}/${id}/plugin.json`));
}

async function fixture(id, version = "1.0.0", minVersionCode = 1000) {
	const zip = new JSZip();
	zip.file(
		"plugin.json",
		JSON.stringify({
			id,
			version,
			price: 0,
			minVersionCode,
			main: "dist/main.js",
		}),
	);
	zip.file("dist/main.js", "// fixture");
	const bytes = await zip.generateAsync({ type: "nodebuffer" });
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	return {
		bytes,
		pin: {
			id,
			version,
			sha256,
			publisher: "1",
			supportedEditor: "cm",
			minVersionCode,
		},
	};
}

async function transport(req) {
	if (typeof req === "string")
		return new Response(
			bundled.find((item) => req.endsWith(item.pin.id + ".zip")).bytes,
		);
	if (req.url.endsWith("/manifest"))
		return Response.json({ plugins: registry });
	if (req.url.endsWith("/preinstall")) {
		sent.push({ id: req.url.split("/").at(-2), ...(await req.json()) });
		return Response.json({ ok: true });
	}
	return new Response(newest.bytes);
}

function filesystem(path) {
	if (path.includes("/plugin/download/"))
		return { readFile: () => download(path) };
	const entry = fakeFiles(files, path);
	return {
		...entry,
		moveTo: async (target) => {
			moves(path, target);
			return entry.moveTo(target);
		},
		createFile: async (name, data) => {
			writes(path, name);
			return entry.createFile(name, data);
		},
	};
}
