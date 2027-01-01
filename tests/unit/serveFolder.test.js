import { beforeEach, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());
const server = vi.hoisted(() => ({
	setOnRequestHandler: vi.fn(),
	send: vi.fn(),
	stop: vi.fn((onSuccess) => onSuccess()),
}));
const createServer = vi.hoisted(() => vi.fn());

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => files.has(url),
		stat: async () => ({ isDirectory: files.get(url) === "folder" }),
	}),
}));
vi.mock("lib/getServedPath", () => ({ default: async (url) => url }));
vi.mock("native/server", () => ({ default: createServer }));

const { default: serveFolder } = await import("lib/appLauncher/serveFolder");
const FOLDER = "file:///projects/calculator";

beforeEach(() => {
	vi.clearAllMocks();
	createServer.mockImplementation((port, onSuccess) => {
		queueMicrotask(onSuccess);
		return server;
	});
	files.clear();
	for (const path of ["index.html", "about.html", "a b.js", "docs/index.html"])
		files.set(`${FOLDER}/${path}`, "file");
	files.set(`${FOLDER}/docs`, "folder");
	files.set("file:///projects/secret.txt", "file");
});

it.each([
	["/", "index.html", "text/html; charset=utf-8"],
	["/index.html", "index.html", "text/html; charset=utf-8"],
	["/about", "about.html", "text/html; charset=utf-8"],
	["/a b.js", "a b.js", "text/javascript; charset=utf-8"],
	["/docs/", "docs/index.html", "text/html; charset=utf-8"],
])("serves %s from %s", async (path, file, type) => {
	const response = await request(path);
	expect(response.path).toBe(`${FOLDER}/${file}`);
	expect(response.headers["Content-Type"]).toBe(type);
});

it("sends a folder's page to the URL that its relative links need", async () => {
	expect(await request("/docs", "a=1")).toMatchObject({
		status: 301,
		headers: { Location: "/docs/?a=1" },
	});
	expect((await request("//docs")).headers.Location).toBe("/docs/");
});

it.each([
	"/missing.js",
	"/missing",
	"/../secret.txt",
	"/%2e%2e/secret.txt",
])("answers %s as not found", async (path) => {
	const response = await request(path);
	expect(response.status).toBe(404);
	expect(response.path).toBeUndefined();
});

it("stops once, however often it is asked to", async () => {
	const stop = await serveFolder(FOLDER, 20001);
	await Promise.all([stop(), stop()]);
	expect(server.stop).toHaveBeenCalledOnce();
});

it("fails if the port can't be used", async () => {
	createServer.mockImplementation((port, onSuccess, onError) => {
		queueMicrotask(() => onError("Address already in use"));
		return server;
	});
	await expect(serveFolder(FOLDER, 20001)).rejects.toBe(
		"Address already in use",
	);
});

async function request(path, query = "") {
	await serveFolder(FOLDER, 20001);
	const [handle] = server.setOnRequestHandler.mock.lastCall;
	await handle({ requestId: "1", path, query });
	return server.send.mock.lastCall[1];
}
