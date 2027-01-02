import { beforeEach, expect, it, vi } from "vitest";

const steps = vi.hoisted(() => []);
const views = vi.hoisted(() => []);
const servePage = vi.hoisted(() => vi.fn());
const clearProfile = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());

vi.mock("fileSystem", () => ({
	default: (url) => ({ exists: async () => !url.includes("deleted") }),
}));
vi.mock("lib/appLauncher/servePage", () => ({ default: servePage }));
vi.mock("lib/appLauncher/link", () => ({
	createLauncherLink: (id) => `acode://launcher/open/${id}`,
}));
vi.mock("utils/codeHighlight", () => ({
	escapeHtml: (text) => text.replace(/</g, "&lt;").replace(/>/g, "&gt;"),
}));
vi.mock("native/webview", () => ({ default: { clearProfile } }));
vi.mock("lib/webview", () => ({
	default: {
		create,
		modes: { FULLSCREEN: "fullscreen" },
		events: { CLOSED: "closed", RENDER_PROCESS_GONE: "renderProcessGone" },
	},
}));

const calculator = createApp("calculator", 20001);
const notes = createApp("notes", 20002);
let openWebApp;
let closeWebApp;
let deleteWebAppData;
let isWebAppOpen;

beforeEach(async () => {
	vi.resetModules();
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("strings", {
		"file has been deleted": "{file} is gone",
		"launcher:port-in-use": "{name} needs {port}",
	});
	steps.length = 0;
	views.length = 0;
	servePage.mockImplementation(async (pageUrl, port) => {
		steps.push(`start ${port}`);
		return {
			url: `http://127.0.0.1:${port}/?key`,
			stop: async () => void steps.push(`stop ${port}`),
		};
	});
	create.mockImplementation(async () => createView());
	({
		default: openWebApp,
		closeWebApp,
		deleteWebAppData,
		isWebAppOpen,
	} = await import("lib/appLauncher/webApp"));
});

it("opens the page with storage and a port of its own", async () => {
	await openWebApp(calculator);
	expect(servePage).toHaveBeenCalledWith(calculator.action.value, 20001);
	expect(create.mock.calls[0][0]).toMatchObject({
		mode: "fullscreen",
		standalone: true,
		title: "calculator",
		profileName: "launcher-calculator",
		launchLink: "acode://launcher/open/calculator",
		launchOrigin: "http://127.0.0.1:20001",
	});
	expect(views[0].loadURL).toHaveBeenCalledWith("http://127.0.0.1:20001/?key");
});

it.each([
	"closed",
	"renderProcessGone",
])("stops the server on %s", async (event) => {
	await openWebApp(calculator);
	views[0].listeners[event]();
	expect(steps).toEqual(["start 20001", "stop 20001"]);
});

it("closes the open app before the next one, even if both open at once", async () => {
	await Promise.all([openWebApp(calculator), openWebApp(notes)]);
	expect(views[0].destroy).toHaveBeenCalledOnce();
	expect(views[1].destroy).not.toHaveBeenCalled();
	expect(steps).toEqual(["start 20001", "stop 20001", "start 20002"]);
});

it("knows which app is open", async () => {
	openWebApp(calculator);
	expect(await isWebAppOpen("calculator")).toBe(true);
	await openWebApp(notes);
	views[0].listeners.closed();
	expect(await isWebAppOpen("calculator")).toBe(false);
	expect(await isWebAppOpen("notes")).toBe(true);
	views[1].listeners.closed();
	expect(await isWebAppOpen("notes")).toBe(false);
});

it("closes an app that is still opening", async () => {
	const opening = openWebApp(calculator);
	await closeWebApp();
	await opening;
	expect(views[0].destroy).toHaveBeenCalledOnce();
	expect(steps).toEqual(["start 20001", "stop 20001"]);
});

it("opens again while the old page is still closing", async () => {
	await openWebApp(calculator);
	views[0].destroy.mockRejectedValue(new Error("WebView not found"));
	await openWebApp(calculator);
	expect(steps).toEqual(["start 20001", "stop 20001", "start 20001"]);
});

it("says what is missing or in the way", async () => {
	const deleted = createApp("deleted", 20003);
	await expect(openWebApp(deleted)).rejects.toThrow("deleted.html is gone");
	servePage.mockRejectedValueOnce("Address already in use");
	await expect(openWebApp(calculator)).rejects.toThrow(
		"calculator needs 20001",
	);
	expect(create).not.toHaveBeenCalled();
	await openWebApp(notes);
	expect(views).toHaveLength(1);
});

it("shows a name that looks like HTML", async () => {
	servePage.mockRejectedValueOnce("Address already in use");
	await expect(openWebApp({ ...calculator, title: "<A$$B>" })).rejects.toThrow(
		"&lt;A$$B&gt; needs 20001",
	);
});

it("leaves no server behind if the page can't be shown", async () => {
	create.mockRejectedValueOnce(new Error("no view"));
	await expect(openWebApp(calculator)).rejects.toThrow("no view");
	expect(steps).toEqual(["start 20001", "stop 20001"]);
});

it("deletes the data of the deleted app only", async () => {
	await deleteWebAppData("calculator");
	expect(clearProfile.mock.calls).toEqual([["launcher-calculator"]]);
});

function createApp(id, port) {
	const label = `${id}.html`;
	const value = `file:///projects/${label}`;
	return { id, title: id, action: { type: "file", value, label, port } };
}

function createView() {
	const view = {
		isDestroyed: false,
		listeners: {},
		loadURL: vi.fn(async () => {}),
		destroy: vi.fn(async () => {}),
		on(event, listener) {
			view.listeners[event] = listener;
		},
	};
	views.push(view);
	return view;
}
