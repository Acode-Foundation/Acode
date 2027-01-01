import { beforeEach, expect, it, vi } from "vitest";

const steps = vi.hoisted(() => []);
const views = vi.hoisted(() => []);
const serveFolder = vi.hoisted(() => vi.fn());
const clearProfile = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());

vi.mock("fileSystem", () => ({
	default: (url) => ({ exists: async () => !url.includes("empty") }),
}));
vi.mock("lib/appLauncher/serveFolder", () => ({ default: serveFolder }));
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
let openProject;
let deleteProjectData;

beforeEach(async () => {
	vi.resetModules();
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("strings", {
		"launcher:no-index-page": "no index",
		"launcher:port-in-use": "{name} needs {port}",
	});
	steps.length = 0;
	views.length = 0;
	serveFolder.mockImplementation(async (folder, port) => {
		steps.push(`start ${port}`);
		return async () => void steps.push(`stop ${port}`);
	});
	create.mockImplementation(async () => createView());
	({ default: openProject, deleteProjectData } = await import(
		"lib/appLauncher/project"
	));
});

it("opens the page with storage and a port of its own", async () => {
	await openProject(calculator);
	expect(create.mock.calls[0][0]).toMatchObject({
		mode: "fullscreen",
		standalone: true,
		title: "calculator",
		profileName: "launcher-calculator",
	});
	expect(views[0].loadURL).toHaveBeenCalledWith("http://127.0.0.1:20001/");
});

it.each([
	"closed",
	"renderProcessGone",
])("stops the server on %s", async (event) => {
	await openProject(calculator);
	views[0].listeners[event]();
	expect(steps).toEqual(["start 20001", "stop 20001"]);
});

it("closes the open project before the next one, even if both open at once", async () => {
	await Promise.all([openProject(calculator), openProject(notes)]);
	expect(views[0].destroy).toHaveBeenCalledOnce();
	expect(views[1].destroy).not.toHaveBeenCalled();
	expect(steps).toEqual(["start 20001", "stop 20001", "start 20002"]);
});

it("opens again while the old page is still closing", async () => {
	await openProject(calculator);
	views[0].destroy.mockRejectedValue(new Error("WebView not found"));
	await openProject(calculator);
	expect(steps).toEqual(["start 20001", "stop 20001", "start 20001"]);
});

it("says what is missing or in the way", async () => {
	const empty = createApp("empty", 20003);
	await expect(openProject(empty)).rejects.toThrow("no index");
	serveFolder.mockRejectedValueOnce("Address already in use");
	await expect(openProject(calculator)).rejects.toThrow(
		"calculator needs 20001",
	);
	expect(create).not.toHaveBeenCalled();
	await openProject(notes);
	expect(views).toHaveLength(1);
});

it("leaves no server behind if the page can't be shown", async () => {
	create.mockRejectedValueOnce(new Error("no view"));
	await expect(openProject(calculator)).rejects.toThrow("no view");
	expect(steps).toEqual(["start 20001", "stop 20001"]);
});

it("deletes the data of the deleted app only", async () => {
	await deleteProjectData("calculator");
	expect(clearProfile.mock.calls).toEqual([["launcher-calculator"]]);
});

function createApp(id, port) {
	const value = `file:///projects/${id}`;
	return { id, title: id, action: { type: "project", value, port } };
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
