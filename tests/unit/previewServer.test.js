// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
	files: new Set(),
	isOffline: false,
	hasUnknownTypes: false,
}));
const browser = vi.hoisted(() => ({ open: vi.fn() }));

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => {
			if (disk.isOffline) throw new Error("Not connected");
			if ([...disk.files].some((file) => url.startsWith(`${file}/`))) {
				throw new Error("Not a directory");
			}
			const [path] = url.split("?");
			return [...disk.files].some(
				(file) => file === url || file.startsWith(`${path}/`),
			);
		},
		stat: async () => {
			const [path] = url.split("?");
			const getName = (file) => decodeURIComponent(file.split("/").pop());
			if (disk.hasUnknownTypes) return { isFile: false, name: getName(path) };
			if (disk.files.has(url)) return { isFile: true, name: getName(path) };
			if (!url.startsWith("ftp:")) {
				return { isFile: false, name: getName(path) };
			}
			const child = [...disk.files].find((file) => file.startsWith(`${path}/`));
			const [childName] = child.slice(path.length + 1).split(/[/?]/);
			return { isFile: child.includes(`/${childName}?`), name: childName };
		},
		readFile: async () => {
			if (!disk.files.has(url)) throw new Error(`Not found: ${url}`);
			return url;
		},
	}),
}));
vi.mock("native/browser", () => ({ default: browser }));
vi.mock("cm/editorUtils", () => ({ getDocText: () => "" }));
vi.mock("components/collapsableList", () => ({ default: vi.fn() }));
vi.mock("components/fileTree", () => ({ default: class {} }));
vi.mock("components/sidebar", () => ({ default: {} }));
vi.mock("components/terminal/loader", () => ({}));
vi.mock("components/tile", () => ({ default: vi.fn() }));
vi.mock("components/toast", () => ({ default: vi.fn() }));
vi.mock("components/tutorial", () => ({ default: vi.fn() }));
vi.mock("dialogs/alert", () => ({ default: vi.fn() }));
vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("dialogs/dialog", () => ({ default: vi.fn() }));
vi.mock("dialogs/prompt", () => ({ default: vi.fn() }));
vi.mock("dialogs/select", () => ({ default: vi.fn() }));
vi.mock("lib/editorFile", () => ({ default: class {} }));
vi.mock("lib/fileIcons", () => ({ default: { onChange: vi.fn() } }));
vi.mock("lib/fileList", () => ({}));
vi.mock("lib/lazyImports", () => ({}));
vi.mock("lib/openFile", () => ({ default: vi.fn() }));
vi.mock("lib/previewBackground", () => ({
	default: { recordRequest: vi.fn(), start: vi.fn(), stop: vi.fn() },
}));
vi.mock("lib/recents", () => ({ default: {} }));
vi.mock("lib/settings", () => ({
	default: {
		value: { serverPort: 8158, previewPort: 8158, previewMode: "inapp" },
	},
}));
vi.mock("pages/markdownPreview", () => ({ default: vi.fn() }));
vi.mock("sidebarApps", () => ({ default: {} }));
vi.mock("sidebarApps/files/selection", () => ({
	default: { onAction: vi.fn() },
}));
vi.mock("utils/copyEntry", () => ({ default: vi.fn() }));
vi.mock("utils/helpers", () => ({
	default: {
		uuid: () => "uuid",
		error: (error) => {
			throw error;
		},
	},
}));

import { addedFolder } from "lib/openFolder";
import run from "lib/run";
import Url from "utils/Url";

const SAF = "content://com.android.externalstorage.documents/tree";
const TERMUX =
	"content://com.termux.documents/tree/%2Fdata%2Fdata%2Fcom.termux%2Ffiles%2Fhome";
const FTP_QUERY = "?security=ftp&mode=passive";

const storages = [
	["file", "file:///storage/emulated/0/app", "file:///storage/emulated/0/app/"],
	["SAF folder", `${SAF}/primary%3Aapp`, `${SAF}/primary%3Aapp::primary:app/`],
	[
		"folder in a SAF storage",
		`${SAF}/primary%3A::primary:app`,
		`${SAF}/primary%3A::primary:app/`,
	],
	["Termux home", TERMUX, `${TERMUX}::/data/data/com.termux/files/home/`],
	[
		"folder in Termux home",
		`${TERMUX}::/data/data/com.termux/files/home/app`,
		`${TERMUX}::/data/data/com.termux/files/home/app/`,
	],
	["SFTP", "sftp://profile-1/home/app", "sftp://profile-1/home/app/"],
	[
		"FTP",
		`ftp://user:pass@host:21/app${FTP_QUERY}`,
		"ftp://user:pass@host:21/app/",
		FTP_QUERY,
	],
];

let server;
let toUri;
let projectPaths;

beforeEach(() => {
	disk.isOffline = false;
	disk.hasUnknownTypes = false;
	browser.open.mockClear();
	vi.spyOn(console, "count").mockImplementation(() => {});
	vi.stubGlobal("strings", {});
	vi.stubGlobal("editorManager", { getFile: () => null });
	vi.stubGlobal("ASSETS_DIRECTORY", "file:///assets/");
	vi.stubGlobal("CACHE_STORAGE", "file:///cache/");
	vi.stubGlobal("sdcard", { formatUri: (uri, resolve) => resolve(uri) });
	vi.stubGlobal("CreateServer", (_port, onStart) => {
		server = {
			stop: vi.fn(),
			send: vi.fn(),
			setOnRequestHandler: (handler) => {
				server.handle = handler;
			},
		};
		queueMicrotask(onStart);
		return server;
	});
	// The app gets this from utils/polyfill.
	String.prototype.hashCode = function () {
		return encodeURIComponent(this);
	};
});

afterEach(() => {
	delete String.prototype.hashCode;
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe.each(storages)("preview of a page in a %s", (_name, ...storage) => {
	beforeEach(() => openProject(...storage));

	it("loads files from a sibling folder", async () => {
		await preview("Front end/Source/settings.html", ["Front end/logo.png"]);

		expect(browser.open.mock.calls[0][0]).toBe(
			"http://127.0.0.1:8158/Front%20end/Source/settings.html",
		);
		expect(await request("settings.html")).toBe(
			"Front end/Source/settings.html",
		);
		expect(await request("../logo.png")).toBe("Front end/logo.png");
	});

	it("loads root links of a built site from the page's folder", async () => {
		await preview("dist/index.html", ["index.html", "dist/assets/app.js"]);

		expect(await request("")).toBe("dist/index.html");
		expect(await request("/assets/app.js")).toBe("dist/assets/app.js");
	});

	it("tells files from folders in extensionless links", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		await preview("dist/page.html", [
			"about/about.js",
			"dist/about.html",
			"dist/blog/index.html",
			"LICENSE",
			"LICENSE.html",
		]);

		expect(await request("/about")).toBe("dist/about.html");
		expect(await request("blog")).toBe("dist/blog/index.html");
		expect(await request("/LICENSE")).toBe("LICENSE");
		expect(await request("/missing")).toBe(404);
	});
});

describe("preview request lookup", () => {
	beforeEach(() => openProject("file:///app", "file:///app/"));

	it("prefers the open folder for root links", async () => {
		await preview("site/page.html", ["style.css", "site/style.css"]);

		expect(await request("/style.css")).toBe("style.css");
		expect(await request("style.css")).toBe("site/style.css");
	});

	it("finds extensionless links next to the page", async () => {
		await preview("site/page.html", [
			"contact.html",
			"site/about.html",
			"site/blog/index.html",
		]);

		expect(await request("/about")).toBe("site/about.html");
		expect(await request("/blog")).toBe("site/blog/index.html");
		expect(await request("/contact")).toBe("contact.html");
	});

	it("serves files that are not reported as files", async () => {
		await preview("site/page.html", ["LICENSE"]);
		disk.hasUnknownTypes = true;

		expect(await request("/LICENSE")).toBe("LICENSE");
	});

	it("escapes special characters in folder names", async () => {
		await preview("drafts#1 50%/page.html", ["logo.png"]);

		expect(await request("")).toBe("drafts#1 50%/page.html");
		expect(await request("../logo.png")).toBe("logo.png");
	});

	it("serves the page's folder when its path cannot be rebuilt", async () => {
		openProject("sftp://profile-1/app", "sftp://profile-1/app/");
		await preview("50%25/page.html", ["50%25/style.css"]);

		expect(browser.open.mock.calls[0][0]).toBe(
			"http://127.0.0.1:8158/page.html",
		);
		expect(await request("style.css")).toBe("50%25/style.css");
	});

	it("answers when looking a file up fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		openProject("sftp://profile-1/app", "sftp://profile-1/app/");
		await preview("dist/index.html");
		disk.isOffline = true;

		expect(await request("/assets/app.js")).toBe(404);
	});
});

describe("preview server access", () => {
	beforeEach(() => openProject("file:///app", "file:///app/"));

	it("serves its own pages", async () => {
		await preview("page.html", [".env"]);

		expect(
			await send({ path: "/.env", headers: { host: "localhost:8158" } }),
		).toBe(".env");
		expect(
			await send({
				path: "/.env",
				headers: { host: "127.0.0.1:8158", origin: "http://127.0.0.1:8158" },
			}),
		).toBe(".env");
	});

	it("refuses other sites", async () => {
		await preview("page.html", [".env"]);

		expect(
			await send({ path: "/.env", headers: { host: "evil.test:8158" } }),
		).toBe(403);
		expect(
			await send({
				path: "/.env",
				headers: { host: "127.0.0.1:8158", origin: "https://evil.test" },
			}),
		).toBe(403);
		expect(
			await send({
				path: "/.env",
				headers: { host: "127.0.0.1:8158", origin: "null" },
			}),
		).toBe(403);
		expect(await send({ path: "/.env" })).toBe(403);
	});
});

function openProject(folderUrl, childPrefix, query = "") {
	addedFolder.splice(0, addedFolder.length, { url: folderUrl });
	toUri = (path) => childPrefix + path + query;
}

/** Opens a page in the preview, with the other files next to it on the disk. */
async function preview(path, otherPaths = []) {
	const uri = toUri(path);
	projectPaths = [path, ...otherPaths];
	disk.files = new Set(projectPaths.map(toUri));
	await run(false, "inapp", false, {
		uri,
		filename: Url.basename(uri),
		location: Url.dirname(uri),
		canRun: async () => true,
	});
	await vi.waitFor(() => expect(browser.open).toHaveBeenCalled());
}

/** Requests a link of the opened page; returns the served file or the status. */
async function request(link) {
	const { pathname, host } = new URL(link, browser.open.mock.calls[0][0]);
	return send({ path: decodeURIComponent(pathname), headers: { Host: host } });
}

/** Sends a raw request to the preview server; returns the served file or the status. */
async function send(req) {
	server.send.mockClear();
	server.handle({ requestId: "1", ...req });
	await vi.waitFor(() => expect(server.send).toHaveBeenCalled());

	const [, { status, path, body }] = server.send.mock.calls[0];
	if (status !== 200) return status;
	// Remote files are served from a cache file named after their hash.
	const served = path?.startsWith(CACHE_STORAGE)
		? decodeURIComponent(path)
		: (path ?? body);
	return projectPaths.find((file) => served.endsWith(toUri(file)));
}
