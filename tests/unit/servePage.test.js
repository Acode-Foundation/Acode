import { beforeEach, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());
const server = vi.hoisted(() => ({
	setOnRequestHandler: vi.fn(),
	send: vi.fn(),
	stop: vi.fn((onSuccess) => onSuccess()),
}));
const createServer = vi.hoisted(() => vi.fn());
const hasServer = vi.hoisted(() => vi.fn());

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => files.has(url),
		readFile: async () => new TextEncoder().encode(files.get(url)).buffer,
		stat: async () => ({ isDirectory: files.get(url) === "folder" }),
	}),
}));
vi.mock("lib/getServedPath", () => ({ default: async (url) => url }));
vi.mock("native/server", () => ({ default: createServer, hasServer }));

const { default: servePage } = await import("lib/appLauncher/servePage");
const FOLDER = "file:///projects/calculator";
const PAGE = `${FOLDER}/calculator.html`;

beforeEach(() => {
	vi.clearAllMocks();
	createServer.mockImplementation((port, onSuccess) => {
		queueMicrotask(onSuccess);
		return server;
	});
	files.clear();
	const names = ["a b.js", "50% off.png", "track #1.mp3"];
	for (const path of [
		"calculator.html",
		"index.html",
		"about.html",
		"docs/index.html",
		...names,
	])
		files.set(`${FOLDER}/${path}`, "file");
	files.set(`${FOLDER}/docs`, "folder");
	files.set("file:///projects/secret.txt", "file");
});

it.each([
	["/", "calculator.html", "text/html; charset=utf-8"],
	["/index.html", "index.html", "text/html; charset=utf-8"],
	["/about", "about.html", "text/html; charset=utf-8"],
	["/a b.js", "a%20b.js", "text/javascript"],
	["/50% off.png", "50%25%20off.png", "image/png"],
	["/track #1.mp3", "track%20%231.mp3", "audio/mpeg"],
	["/docs/", "docs/index.html", "text/html; charset=utf-8"],
])("serves %s from %s", async (path, file, type) => {
	const response = await request(path);
	expect(response.path).toBe(`${FOLDER}/${file}`);
	expect(response.headers["Content-Type"]).toBe(type);
});

it.each([
	'<meta charset="windows-1251">',
	'<META http-equiv="Content-Type" content="text/html; charset=windows-1251">',
])("leaves the encoding to a page with %s", async (page) => {
	files.set(PAGE, `<!DOCTYPE html><head>${page}`);
	expect((await request("/")).headers["Content-Type"]).toBe("text/html");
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
	const { stop } = await servePage(PAGE, 20001);
	await Promise.all([stop(), stop()]);
	expect(server.stop).toHaveBeenCalledOnce();
});

it("fails if the port can't be used", async () => {
	createServer.mockImplementation((port, onSuccess, onError) => {
		queueMicrotask(() => onError("Address already in use"));
		return server;
	});
	await expect(servePage(PAGE, 20001)).rejects.toBe("Address already in use");
});

it("leaves the server of a preview on its port alone", async () => {
	hasServer.mockReturnValueOnce(true);
	await expect(servePage(PAGE, 20001)).rejects.toThrow("20001");
	expect(createServer).not.toHaveBeenCalled();
});

it("answers only the page that was opened with its URL", async () => {
	const { url } = await servePage(PAGE, 20001);
	const { origin, pathname, search } = new URL(url);
	expect(origin + pathname).toBe("http://127.0.0.1:20001/");
	expect((await send("/", "")).status).toBe(403);
	expect((await send("/a b.js", "", "acode-20001=guess")).status).toBe(403);

	const entry = await send("/", search.slice(1));
	expect(entry).toMatchObject({ status: 302, headers: { Location: "/" } });
	const [cookie] = entry.headers["Set-Cookie"].split("; ");
	const response = await send("/a b.js", "", `theme=dark; ${cookie}`);
	expect(response.path).toBe(`${FOLDER}/a%20b.js`);
});

it("escapes the names of files on an SFTP server", async () => {
	const folder = "sftp://profile-1/calculator";
	files.set(`${folder}/index.html`, "file");
	files.set(`${folder}/50%25 off.png`, "file");
	const response = await request("/50% off.png", "", `${folder}/index.html`);
	expect(response.path).toBe(`${folder}/50%25 off.png`);
});

it("serves only the page if Android gives no access to its folder", async () => {
	const url = "content://media.documents/document/12";
	expect(await request("/", "", url)).toMatchObject({
		path: url,
		headers: { "Content-Type": "text/html; charset=utf-8" },
	});
	expect((await request("/style.css", "", url)).status).toBe(404);
});

async function request(path, query = "", pageUrl = PAGE) {
	const { url } = await servePage(pageUrl, 20001);
	const entry = await send("/", new URL(url).search.slice(1));
	return send(path, query, entry.headers["Set-Cookie"].split(";")[0]);
}

async function send(path, query, cookie) {
	const [handle] = server.setOnRequestHandler.mock.lastCall;
	await handle({ requestId: "1", path, query, headers: { cookie } });
	return server.send.mock.lastCall[1];
}
