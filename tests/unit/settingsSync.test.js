import { afterEach, beforeEach, expect, it, vi } from "vitest";
import loadSettings from "../helpers/loadSettings";
import createSyncServer from "../helpers/settingsSyncServer";

const PLUGIN = "some.plugin";
const NEW_COMMAND = "addedCommand";
const ACCOUNT = { id: 7, acode_pro: 1 };

let server;
let account;
let devices;
let linkPurchases;
let finishLinking;

beforeEach(() => {
	server = createSyncServer(ACCOUNT.id);
	account = ACCOUNT;
	devices = [];
	linkPurchases = vi.fn();
	finishLinking = vi.fn();
	vi.stubGlobal("fetch", server.fetch);
	vi.stubGlobal("window", new EventTarget());
	vi.stubGlobal("document", new EventTarget());
	vi.stubGlobal("KEYBINDING_FILE", "file:///data/.key-bindings.json");
	vi.stubGlobal(
		"strings",
		new Proxy({}, { get: (_target, name) => String(name) }),
	);
});

afterEach(() => {
	for (const device of devices) device.sync.disable();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("backs up settings, plugin settings and key bindings", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { level: 3 }, addedInNewerVersion: "x" },
		keyBindings: { save: "Ctrl-S" },
	});
	await phone.enable();

	expect(server.data.settings).toMatchObject({
		tabSize: 8,
		[PLUGIN]: { level: 3 },
		addedInNewerVersion: "x",
	});
	expect(server.data.keyBindings).toEqual({ save: "Ctrl-S" });
	expect(phone.sync.status.state).toBe("synced");
	expect(server.requests).toEqual(["GET", "PATCH"]);
});

it("brings the account's settings to a new device without asking", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { level: 3 }, addedInNewerVersion: "x" },
		keyBindings: { save: "Ctrl-S" },
	});
	await phone.enable();
	const tablet = await createDevice({ keyBindings: { open: "Ctrl-O" } });
	const choose = vi.fn();
	await tablet.enable(choose);

	expect(choose).not.toHaveBeenCalled();
	expect(tablet.file()).toMatchObject({
		tabSize: 8,
		[PLUGIN]: { level: 3 },
		addedInNewerVersion: "x",
	});
	expect(tablet.keyBindings()).toEqual({ save: "Ctrl-S", open: "Ctrl-O" });
	expect(server.data.keyBindings).toEqual(tablet.keyBindings());
});

it.each([
	["account", 8],
	["device", 3],
])("keeps the settings of the %s when the user chooses it", async (choice, tabSize) => {
	const phone = await createDevice({ settings: { tabSize: 8, autosave: 500 } });
	await phone.enable();
	const tablet = await createDevice({
		settings: { tabSize: 3, onlyHere: true },
	});
	await tablet.enable(async () => choice);

	expect(tablet.settings.value.tabSize).toBe(tabSize);
	expect(server.data.settings).toMatchObject({ tabSize, onlyHere: true });
});

it("changes nothing when the user makes no choice", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	const tablet = await createDevice({ settings: { tabSize: 3 } });
	await tablet.enable(async () => undefined);

	expect(tablet.sync.status.state).toBe("off");
	expect(tablet.settings.value.tabSize).toBe(3);
	expect(server.data.settings.tabSize).toBe(8);
});

it.each([
	["device", { tabSize: 3, softTab: false, autosave: 0 }],
	["account", { tabSize: 8, softTab: true, autosave: 500 }],
])("asks when both sides changed, and keeps the settings of the %s", async (choice, expected) => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	await phone.change({ tabSize: 8, autosave: 500 });
	await tablet.change({ tabSize: 3, softTab: false }, async () => choice);
	await phone.run(() => phone.sync.sync());

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(phone.choose).not.toHaveBeenCalled();
	expect(server.data.settings).toMatchObject(expected);
	expect(phone.settings.value).toMatchObject(expected);
	expect(tablet.settings.value).toMatchObject(expected);
	expect(tablet.sync.status.state).toBe("synced");
});

it("asks when only different settings changed", async () => {
	const [phone, tablet] = await createSyncedDevices(
		{ tabSize: 2 },
		{ save: "Ctrl-S" },
	);
	phone.writeKeyBindings({ save: "Ctrl-P" });
	await phone.change({});
	await tablet.change({ tabSize: 3 }, async () => "account");

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(tablet.settings.value.tabSize).toBe(2);
	expect(tablet.keyBindings()).toEqual({ save: "Ctrl-P" });
});

it.each([
	["device", { save: "Ctrl-S" }],
	["account", { save: "Ctrl-P", find: "Ctrl-F" }],
])("keeps what the %s removed removed", async (choice, expected) => {
	const [phone, tablet] = await createSyncedDevices(
		{},
		{ save: "Ctrl-S", find: "Ctrl-F", open: "Ctrl-O" },
	);
	phone.writeKeyBindings({ save: "Ctrl-P", find: "Ctrl-F" });
	await phone.change({});
	tablet.writeKeyBindings({ save: "Ctrl-S", open: "Ctrl-O" });
	await tablet.change({}, async () => choice);

	expect(tablet.keyBindings()).toEqual(
		choice === "device" ? { ...expected, open: "Ctrl-O" } : expected,
	);
	expect(server.data.keyBindings).toEqual(tablet.keyBindings());
});

it.each([
	["account", { level: 1, onlyPhone: true, onlyTablet: true }],
	["device", { level: 2, onlyPhone: true, onlyTablet: true }],
])("keeps plugin options only one side has when choosing the %s", async (choice, expected) => {
	const [phone, tablet] = await createSyncedDevices({ [PLUGIN]: { level: 0 } });
	await phone.change({ [PLUGIN]: { level: 1, onlyPhone: true } });
	await tablet.change(
		{ [PLUGIN]: { level: 2, onlyTablet: true } },
		async () => choice,
	);

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(tablet.settings.value[PLUGIN]).toEqual(expected);
	expect(server.data.settings[PLUGIN]).toEqual(expected);
});

it.each([
	["account", { level: 1 }],
	["device", { level: 2, old: true }],
])("removes a plugin option the account removed only when choosing the account: %s", async (choice, expected) => {
	const [phone, tablet] = await createSyncedDevices({
		[PLUGIN]: { level: 0, old: true },
	});
	await phone.change({ [PLUGIN]: { level: 1 } });
	await tablet.change(
		{ [PLUGIN]: { level: 2, old: true } },
		async () => choice,
	);

	expect(tablet.settings.value[PLUGIN]).toEqual(expected);
	expect(server.data.settings[PLUGIN]).toEqual(expected);
});

it("recognizes its own changes when the reply to them got lost", async () => {
	const [phone] = await createSyncedDevices({ tabSize: 2 });
	let isOffline = false;
	vi.stubGlobal("fetch", async (url, options) => {
		if (isOffline) throw new TypeError("Offline");
		const response = await server.fetch(url, options);
		isOffline = options?.method === "PATCH";
		if (isOffline) throw new TypeError("Connection lost");
		return response;
	});
	await phone.change({ tabSize: 3 });
	expect(server.data.settings.tabSize).toBe(3);
	await phone.change({ tabSize: 4 });
	expect(phone.sync.status.state).toBe("failed");

	vi.stubGlobal("fetch", server.fetch);
	await phone.change({ tabSize: 5 });

	expect(phone.choose).not.toHaveBeenCalled();
	expect(phone.sync.status.state).toBe("synced");
	expect(server.data.settings.tabSize).toBe(5);
});

it("asks when the account removed what changed here", async () => {
	const [phone, tablet] = await createSyncedDevices({
		[PLUGIN]: { level: 1 },
	});
	delete phone.settings.value[PLUGIN];
	await phone.change({});
	await tablet.change({ [PLUGIN]: { level: 2 } }, async () => "account");

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(tablet.settings.value).not.toHaveProperty([PLUGIN]);
	expect(server.data.settings).not.toHaveProperty([PLUGIN]);
});

it("doesn't ask when both choices would give the same settings", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	await phone.change({ tabSize: 8, autosave: 500 });
	tablet.settings.value[PLUGIN] = { level: 1 };
	await tablet.change({ tabSize: 8 });

	expect(tablet.choose).not.toHaveBeenCalled();
	expect(server.data.settings).toMatchObject({
		tabSize: 8,
		autosave: 500,
		[PLUGIN]: { level: 1 },
	});
	expect(tablet.settings.value.autosave).toBe(500);
});

it.each([
	["phone", "tablet"],
	["tablet", "phone"],
])("doesn't take a new setting's default for a choice when the %s syncs first", async (first, second) => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	const devices = { phone, tablet };
	addSetting(phone, "addedByUpdate", true);
	addSetting(tablet, "addedByUpdate", true);
	phone.settings.value.addedByUpdate = false;
	await devices[first].change({});
	await devices[second].change({});
	await devices[first].run(() => devices[first].sync.sync());

	expect(phone.choose).not.toHaveBeenCalled();
	expect(tablet.choose).not.toHaveBeenCalled();
	expect(server.data.settings.addedByUpdate).toBe(false);
	expect(phone.settings.value.addedByUpdate).toBe(false);
	expect(tablet.settings.value.addedByUpdate).toBe(false);
});

it("doesn't take a new key binding's default for a choice", async () => {
	const [phone, tablet] = await createSyncedDevices({}, { save: "Ctrl-S" });
	phone.writeKeyBindings({ save: "Ctrl-S", [NEW_COMMAND]: "Ctrl-9" });
	await phone.change({});
	tablet.writeKeyBindings({ save: "Ctrl-S", [NEW_COMMAND]: "Ctrl-N" });
	await tablet.change({});

	expect(tablet.choose).not.toHaveBeenCalled();
	expect(tablet.keyBindings()[NEW_COMMAND]).toBe("Ctrl-9");
	expect(server.data.keyBindings[NEW_COMMAND]).toBe("Ctrl-9");
});

it("asks when a new setting was changed on both sides", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	addSetting(phone, "addedByUpdate", 1);
	addSetting(tablet, "addedByUpdate", 1);
	await phone.change({ addedByUpdate: 2 });
	await tablet.change({ addedByUpdate: 3 }, async () => "account");

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(tablet.settings.value.addedByUpdate).toBe(2);
});

it("backs up the default of a new setting", async () => {
	const [phone] = await createSyncedDevices({ tabSize: 2 });
	addSetting(phone, "addedByUpdate", true);
	await phone.change({});

	expect(server.data.settings.addedByUpdate).toBe(true);
});

it("asks when a setting changes on both sides while the account is read", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	await phone.change({ tabSize: 8 });
	server.refuse = (method) => {
		if (method !== "GET") return;
		server.refuse = null;
		tablet.settings.value.tabSize = 3;
	};
	await tablet.run(() => tablet.sync.sync());

	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(tablet.settings.value.tabSize).toBe(3);
	expect(server.data.settings.tabSize).toBe(8);
});

it("changes nothing until the user answers, and doesn't ask after every change", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	await phone.change({ tabSize: 8 });
	await tablet.change({ tabSize: 3 }, async () => undefined);
	expect(tablet.sync.status.state).toBe("waiting");

	vi.useFakeTimers();
	await tablet.run(() => tablet.settings.update({ softTab: false }, false));
	await vi.advanceTimersByTimeAsync(600_000);
	window.dispatchEvent(new Event("online"));
	await vi.advanceTimersByTimeAsync(1000);
	expect(tablet.choose).toHaveBeenCalledOnce();
	expect(server.data.settings).toMatchObject({ tabSize: 8, softTab: true });
	expect(tablet.settings.value.tabSize).toBe(3);

	tablet.choose.mockResolvedValue("device");
	await tablet.run(() => tablet.sync.sync());
	expect(tablet.sync.status.state).toBe("synced");
	expect(server.data.settings).toMatchObject({ tabSize: 3, softTab: false });
});

it("doesn't repeat an unanswered question when the app resumes", async () => {
	const phone = await createDevice({ settings: { tabSize: 2 } });
	await phone.enable();
	const { settings, keyBindings } = server.data;
	server.data = { settings: { ...settings, tabSize: 8 }, keyBindings };
	server.revision++;
	await phone.change({ tabSize: 3 }, async () => undefined);
	expect(phone.choose).toHaveBeenCalledOnce();

	const now = Date.now();
	const clock = vi.spyOn(Date, "now").mockReturnValue(now + 600_000);
	server.requests.length = 0;
	document.dispatchEvent(new Event("resume"));
	await new Promise((resolve) => setTimeout(resolve, 50));
	clock.mockRestore();

	expect(server.requests).toEqual([]);
	expect(phone.choose).toHaveBeenCalledOnce();
	expect(phone.sync.status.state).toBe("waiting");
});

it("doesn't sync the consent to count Discover apps views", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 2 });
	await phone.change({ countDiscoverViews: true, tabSize: 8 });
	await tablet.run(() => tablet.sync.sync());

	expect(server.data.settings).not.toHaveProperty("countDiscoverViews");
	expect(tablet.settings.value).toMatchObject({
		countDiscoverViews: false,
		tabSize: 8,
	});
	expect(phone.settings.value.countDiscoverViews).toBe(true);
});

it("carries removed settings and key bindings over", async () => {
	const [phone, tablet] = await createSyncedDevices(
		{ [PLUGIN]: { level: 1 } },
		{ save: "Ctrl-S", open: "Ctrl-O" },
	);
	delete phone.settings.value[PLUGIN];
	phone.writeKeyBindings({ save: "Ctrl-S" });
	await phone.change({});
	await tablet.run(() => tablet.sync.sync());

	expect(tablet.settings.value).not.toHaveProperty([PLUGIN]);
	expect(tablet.keyBindings()).toEqual({ save: "Ctrl-S" });
});

it("never uploads secrets, and keeps those of each device", async () => {
	const [phone, tablet] = await createSyncedDevices({
		[PLUGIN]: { level: 1, apiKey: "phone-key", list: [{ password: "p" }] },
		"other.plugin": { note: "ghp_abcdef" },
	});
	expect(JSON.stringify(server.data)).not.toMatch(/phone-key|password|ghp_/);
	expect(server.data.settings).not.toHaveProperty(["other.plugin"]);

	await tablet.change({ [PLUGIN]: { level: 5, token: "tablet-token" } });
	await phone.run(() => phone.sync.sync());
	expect(phone.settings.value[PLUGIN]).toEqual({
		level: 5,
		apiKey: "phone-key",
		list: [{ password: "p" }],
	});
	expect(phone.settings.value["other.plugin"]).toEqual({ note: "ghp_abcdef" });
});

it.each([
	["auth", "hunter2"],
	["pwd", "hunter2"],
	["bearer", "abc"],
	["sessionId", "abc"],
	["signingKey", "abc"],
	["key", "9f8c2b7e4d1a6053c9e8"],
	["azureKey", "Zm9vYmFyMTIzNDU2Nzg5MA=="],
	["value", "sk_live_abc123"],
	["value", "sk-proj-abcdefghijklmnop"],
	["value", "Basic abcdefghijklmnop"],
	["value", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln"],
	["value", "Bearer abc"],
	["server", "https://user:hunter2@example.com"],
	["value", "-----BEGIN PRIVATE KEY-----"],
	["passwordValue", "hunter2"],
	["clientSecretText", "hunter2"],
	["openaiApiKeyValue", "abc"],
	["smtpPass", "hunter2"],
	["token2", "abc"],
	["value", "0123456789abcdef0123456789abcdef"],
	["value", `${"Ab1/".repeat(21)}Ab==`],
])("never uploads a secret kept as %s: %s", async (name, secret) => {
	const phone = await createDevice({
		settings: { [PLUGIN]: { level: 1, [name]: secret } },
	});
	await phone.enable();

	expect(server.data.settings[PLUGIN]).toEqual({ level: 1 });
	expect(phone.settings.value[PLUGIN][name]).toBe(secret);
});

it("uploads plugin settings that only resemble secrets", async () => {
	const settings = {
		maxTokens: 4096,
		author: "Someone",
		shortcutKey: "Ctrl-Shift-Alt-F1",
		restoreSession: true,
		keyboard: "qwerty",
		language: "sk-SK",
		theme: "Basic dark",
		url: "https://example.com/user@home",
		profile: "0b8f7c1e-7d1b-4c57-9f5e-2a6f0c9d1e3b",
		folder: "/storage/emulated/0/Documents/projects/website",
		tokenColor: "red",
	};
	const phone = await createDevice({ settings: { [PLUGIN]: settings } });
	await phone.enable();

	expect(server.data.settings[PLUGIN]).toEqual(settings);
});

it("uploads every setting of Acode itself that isn't kept on the device", async () => {
	const phone = await createDevice();
	await phone.enable();

	const missing = Object.keys(
		JSON.parse(JSON.stringify(phone.settings.value)),
	).filter((key) => !(key in server.data.settings));
	expect(missing.sort()).toEqual([
		"appIcon",
		"countDiscoverViews",
		"pluginsDisabled",
	]);
	expect(server.data.settings.terminalSettings).toEqual(
		phone.settings.value.terminalSettings,
	);
});

it.each([
	["changed with the app theme", { editorTheme: "dracula" }],
	["changed before", {}],
])("takes over the editor theme when leaving the System theme, %s", async (_name, editorTheme) => {
	const phone = await createDevice({
		settings: { appTheme: "dark", editorTheme: "dracula", tabSize: 8 },
	});
	await phone.enable();
	const tablet = await createDevice({
		settings: { appTheme: "system", editorTheme: "light", tabSize: 3 },
	});
	await tablet.enable(async () => "device");
	expect(tablet.settings.value.editorTheme).toBe("light");

	await phone.run(() => phone.sync.sync());
	await phone.change({ appTheme: "dark", ...editorTheme });
	await tablet.run(() => tablet.sync.sync());

	expect(tablet.settings.value).toMatchObject({
		appTheme: "dark",
		editorTheme: "dracula",
	});
	expect(server.data.settings.editorTheme).toBe("dracula");
});

it("keeps this device's editor theme when changing to the System theme", async () => {
	const [phone, tablet] = await createSyncedDevices({
		appTheme: "dark",
		editorTheme: "dracula",
	});
	await phone.change({ appTheme: "system" });
	server.data.settings.editorTheme = "light";
	server.revision++;
	await tablet.run(() => tablet.sync.sync());

	expect(tablet.settings.value).toMatchObject({
		appTheme: "system",
		editorTheme: "dracula",
	});
});

it("leaves settings alone that belong to one device", async () => {
	const [phone, tablet] = await createSyncedDevices({
		appIcon: "neon",
		pluginsDisabled: { a: true },
		appTheme: "system",
	});
	await phone.change({ editorTheme: "light" });

	expect(server.data.settings).not.toHaveProperty("appIcon");
	expect(server.data.settings).not.toHaveProperty("pluginsDisabled");
	expect(server.data.settings).not.toHaveProperty("editorTheme");
	expect(tablet.settings.value.appIcon).toBe("default");
});

it("doesn't replace a theme on other devices because it is missing here", async () => {
	const [phone, tablet] = await createSyncedDevices({ appTheme: "dark" });
	await phone.change({ appTheme: "plugin-theme" });
	await tablet.run(() => tablet.sync.sync());
	await tablet.change({ tabSize: 8 });

	expect(tablet.settings.value.appTheme).toBe("dark");
	expect(server.data.settings).toMatchObject({
		appTheme: "plugin-theme",
		tabSize: 8,
	});
});

it("keeps a value whose type this version doesn't support in the account", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 8 });
	server.data.settings.tabSize = { width: 8 };
	server.revision++;
	await tablet.run(() => tablet.sync.sync());
	await tablet.change({ softTab: false });

	expect(tablet.settings.value.tabSize).toBe(8);
	expect(server.data.settings.tabSize).toEqual({ width: 8 });
	expect(phone.settings.value.tabSize).toBe(8);
});

it("gets the settings back when the settings file is lost", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	const restarted = await phone.restart({ fileContent: "{ broken" });
	await restarted.run(() => restarted.sync.start());
	await restarted.settle();

	expect(server.data.settings.tabSize).toBe(8);
	expect(restarted.file().tabSize).toBe(8);
});

it("sends changes made while the app was closed or offline", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	vi.spyOn(console, "error").mockImplementationOnce(() => {});
	server.refuse = () => {
		throw new TypeError("Failed to fetch");
	};
	await phone.change({ tabSize: 3 });
	expect(phone.sync.status).toMatchObject({
		state: "failed",
		error: "sync failed",
	});

	server.refuse = null;
	const restarted = await phone.restart();
	await restarted.run(() => restarted.sync.start());
	await restarted.settle();
	expect(server.data.settings.tabSize).toBe(3);
});

it("syncs the rest when one setting is too large", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { cache: "large" } },
	});
	refuseLargeCache();
	await phone.enable();

	expect(server.data.settings.tabSize).toBe(8);
	expect(phone.sync.status).toMatchObject({
		state: "synced",
		skipped: [PLUGIN],
	});
});

it.each([
	["smaller", { cache: "small" }],
	["removed", undefined],
])("syncs a setting that was too large once it is %s", async (_name, value) => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { cache: "large" } },
	});
	refuseLargeCache();
	await phone.enable();
	if (value) phone.settings.value[PLUGIN] = value;
	else delete phone.settings.value[PLUGIN];
	await phone.change({});

	expect(server.data.settings[PLUGIN]).toEqual(value);
	expect(phone.sync.status).toMatchObject({ state: "synced", skipped: [] });
});

it("sends a setting that is too large again only when it changes", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { cache: "large" } },
	});
	refuseLargeCache();
	await phone.enable();
	server.requests.length = 0;
	await phone.change({ tabSize: 3 });

	expect(server.requests).toEqual(["PATCH"]);
	phone.settings.value[PLUGIN] = { cache: "large", level: 3 };
	await phone.change({ tabSize: 4 });

	expect(server.requests).toEqual(["PATCH", "PATCH", "PATCH"]);
	expect(server.data.settings.tabSize).toBe(4);
	expect(phone.sync.status.skipped).toEqual([PLUGIN]);
});

it("leaves out the largest setting when the server can't read the request", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8, [PLUGIN]: { cache: "a".repeat(5000) } },
	});
	refuseLargeRequests();
	await phone.enable();

	expect(server.data.settings.tabSize).toBe(8);
	expect(phone.sync.status).toMatchObject({
		state: "synced",
		skipped: [PLUGIN],
	});
});

it("leaves out no setting when a key binding makes the request too large", async () => {
	const phone = await createDevice({
		settings: { tabSize: 8 },
		keyBindings: { save: "a".repeat(5000) },
	});
	refuseLargeRequests();
	await phone.enable();
	await phone.run(() => phone.sync.sync());

	expect(phone.sync.status).toMatchObject({ state: "failed", skipped: [] });
});

it("turns off when the account's copy is deleted, without uploading it again", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 8 });
	await phone.run(() => phone.sync.erase());
	await tablet.change({ tabSize: 3 });

	expect(server.data).toBeNull();
	expect(phone.sync.status.state).toBe("off");
	expect(tablet.sync.status.state).toBe("off");
	expect(tablet.settings.value.tabSize).toBe(3);
});

it("goes back to an earlier version and keeps settings added since", async () => {
	const [phone, tablet] = await createSyncedDevices({ tabSize: 8 });
	await phone.change({ tabSize: 3, softTab: false });
	const [version] = await phone.run(() => phone.sync.versions());
	phone.settings.value.addedLater = 1;
	await phone.run(() => phone.sync.restore(version.revision));
	await tablet.run(() => tablet.sync.sync());

	for (const { value } of [phone.settings, tablet.settings])
		expect(value).toMatchObject({ tabSize: 8, softTab: true, addedLater: 1 });
});

it.each([
	["there are changes", { tabSize: 3 }],
	["nothing changed", {}],
])("stops when the server sees another account than the app and %s", async (_name, changes) => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	const { data } = server;
	server.userId = 8;

	await phone.change(changes);
	await phone.run(() => phone.sync.sync());
	expect(server.data).toEqual(data);
	expect(await phone.run(() => phone.sync.status.state)).toBe("off");
	expect(phone.settings.value.tabSize).toBe(changes.tabSize ?? 8);
});

it("deletes the copy of the signed-in account while sync is off, also without Pro", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	await phone.run(() => phone.sync.disable());
	account = { ...ACCOUNT, acode_pro: 0 };

	await phone.run(() => phone.sync.erase());
	expect(server.data).toBeNull();
	account = null;
	await expect(phone.run(() => phone.sync.erase())).rejects.toMatchObject({
		status: 401,
	});
});

it("doesn't delete another account's copy", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	server.userId = 8;

	await expect(phone.run(() => phone.sync.erase())).rejects.toThrow();
	expect(server.data.settings.tabSize).toBe(8);
});

it("needs a signed-in account with Pro, and never mixes accounts", async () => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	for (const [user, status] of [
		[null, 401],
		[{ id: 7, acode_pro: 0 }, 403],
	]) {
		account = user;
		await expect(phone.enable()).rejects.toMatchObject({ status });
	}
	expect(server.requests).toEqual([]);

	account = ACCOUNT;
	await phone.enable();
	account = { id: 8, acode_pro: 1 };
	const { length } = server.requests;
	await phone.change({ tabSize: 3 });
	expect(phone.sync.status.state).toBe("off");
	expect(server.requests).toHaveLength(length);
});

it("links Pro from a store to the account first", async () => {
	const phone = await createDevice();
	account = { id: 7, acode_pro: 0 };
	linkPurchases.mockImplementation(async () => {
		account = ACCOUNT;
	});
	await phone.enable();
	expect(phone.sync.status.state).toBe("synced");

	await phone.enable();
	expect(linkPurchases).toHaveBeenCalledOnce();
});

it("waits for Pro from a store at a later sync, without asking for it again", async () => {
	const phone = await createDevice();
	await phone.enable();
	account = { id: 7, acode_pro: 0 };
	finishLinking.mockImplementation(async () => {
		account = ACCOUNT;
	});
	await phone.run(() => phone.sync.sync());
	expect(finishLinking).toHaveBeenCalledOnce();
	expect(linkPurchases).not.toHaveBeenCalled();
	expect(phone.sync.status.state).toBe("synced");
});

it.each([
	["turned off", "disable"],
	["deleted", "erase"],
])("stays off when it is %s while Pro is being linked", async (_name, action) => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	account = { id: 7, acode_pro: 0 };
	let finish;
	linkPurchases.mockReturnValue(
		new Promise((resolve) => {
			finish = resolve;
		}),
	);
	const enabled = phone.enable();
	await vi.waitFor(() => expect(linkPurchases).toHaveBeenCalledOnce());
	const stopped = phone.run(() => phone.sync[action]());
	account = ACCOUNT;
	finish();
	await Promise.all([enabled, stopped]);
	expect(phone.sync.status.state).toBe("off");
});

it.each([
	["reads the account", "GET"],
	["sends changes", "PATCH"],
])("stops when another account signs in while it %s", async (_name, during) => {
	const phone = await createDevice({ settings: { tabSize: 8 } });
	await phone.enable();
	const other = createSyncServer(8);
	other.revision = server.revision + 5;
	other.data = { settings: { tabSize: 3 }, keyBindings: {} };
	server.refuse = (method) => {
		if (method !== during) return;
		account = { id: 8, acode_pro: 1 };
		Object.assign(server, {
			refuse: null,
			revision: other.revision,
			data: other.data,
		});
	};
	if (during === "PATCH") phone.settings.value.softTab = false;
	await phone.run(() => phone.sync.sync());

	expect(phone.sync.status.state).toBe("off");
	expect(phone.settings.value.tabSize).toBe(8);
	expect(server.data).toEqual({ settings: { tabSize: 3 }, keyBindings: {} });
});

it("sends several changes together, and none when nothing changed", async () => {
	const phone = await createDevice();
	await phone.enable();
	vi.useFakeTimers();
	server.requests.length = 0;
	await phone.run(() => phone.settings.update({ tabSize: 4 }, false));
	await vi.advanceTimersByTimeAsync(6000);
	await phone.run(() => phone.settings.update({ tabSize: 8 }, false));
	await vi.advanceTimersByTimeAsync(6000);
	expect(server.requests).toEqual(["PATCH"]);
	expect(server.data.settings.tabSize).toBe(8);

	await vi.advanceTimersByTimeAsync(600_000);
	expect(server.requests).toEqual(["PATCH"]);
});

/** The server doesn't read such a request, so it can't name a setting. */
function refuseLargeRequests() {
	server.refuse = (_method, body) =>
		JSON.stringify(body ?? {}).length > 5000 && {
			status: 413,
			body: { error: "Too large" },
		};
}

function refuseLargeCache() {
	server.refuse = (_method, body) =>
		body?.changes.settings.set[PLUGIN]?.cache === "large" && {
			status: 413,
			body: { error: "Too large", key: `settings.${PLUGIN}` },
		};
}

async function createSyncedDevices(settings, keyBindings) {
	const phone = await createDevice({ settings, keyBindings });
	await phone.enable();
	const tablet = await createDevice();
	await tablet.enable();
	return [phone, tablet];
}

/** A device with the real settings store and its own copy of the sync client. */
async function createDevice({
	settings,
	keyBindings = {},
	fileContent = JSON.stringify({ appTheme: "dark", ...settings }),
	storage = new Map(),
} = {}) {
	const files = {
		settings: fileContent,
		keyBindings: JSON.stringify(keyBindings),
	};
	const store = await loadSettings(createFile(files, "settings"));
	const choose = vi.fn();

	vi.resetModules();
	vi.doMock("lib/settings", () => ({ default: store }));
	vi.doMock("lib/config", () => ({
		default: { API_BASE: "https://acode.app/api" },
	}));
	vi.doMock("lib/auth", () => ({
		default: { getLoggedInUser: async () => account },
		loginEvents: { addListener: vi.fn() },
	}));
	vi.doMock("lib/linkPurchases", () => ({
		default: linkPurchases,
		finishLinking,
	}));
	vi.doMock("lib/reloadSettings", () => ({
		applyChangedSettings: vi.fn(async () => {}),
	}));
	vi.doMock("lib/keyBindings", () => ({
		default: { [NEW_COMMAND]: "Ctrl-N" },
	}));
	vi.doMock("fileSystem", () => ({
		default: () => createFile(files, "keyBindings"),
	}));
	vi.doMock("cm/themes", () => ({ getThemeById: () => ({}) }));
	vi.doMock("theme/list", () => ({
		default: { get: (id) => ["dark", "system"].includes(id) },
	}));
	vi.doMock("dialogs/select", () => ({ default: choose }));
	vi.doMock("components/toast", () => ({ default: vi.fn() }));
	vi.stubGlobal("sdcard", { watchFile: vi.fn() });
	const { default: sync } = await import("lib/settingsSync");

	const device = {
		sync,
		choose,
		settings: store,
		file: () => JSON.parse(files.settings),
		keyBindings: () => JSON.parse(files.keyBindings),
		writeKeyBindings(bindings) {
			files.keyBindings = JSON.stringify(bindings);
		},
		async run(task) {
			vi.stubGlobal("localStorage", {
				getItem: (key) => storage.get(key) ?? null,
				setItem: (key, value) => storage.set(key, value),
				removeItem: (key) => storage.delete(key),
			});
			return task();
		},
		settle: () => device.run(() => sync.sync(false)),
		async enable(choose = vi.fn()) {
			await device.run(() => sync.enable(choose));
			await device.settle();
		},
		async change(settings, answer) {
			choose.mockImplementation(answer ?? (() => {}));
			await device.run(() => store.update(settings, false));
			await device.settle();
		},
		restart: (options) =>
			createDevice({
				fileContent: files.settings,
				keyBindings: device.keyBindings(),
				storage,
				...options,
			}),
	};
	devices.push(device);
	return device;
}

/** What an update of the app does that comes with a new setting. */
function addSetting({ settings }, name, value) {
	const { getDefault } = settings;
	settings.getDefault = (key) =>
		key === name ? value : getDefault.call(settings, key);
	settings.value[name] = value;
}

function createFile(files, name) {
	return {
		exists: async () => true,
		readFile: async (format) =>
			format === "json" ? JSON.parse(files[name]) : files[name],
		writeFile: async (content) => {
			files[name] = content;
		},
	};
}
