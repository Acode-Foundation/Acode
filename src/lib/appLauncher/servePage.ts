import fsOperation from "fileSystem";
import getServedPath from "lib/getServedPath";
import { contentType, lookup } from "mime-types";
import createServer, { hasServer } from "native/server";
import createRandomKey from "utils/createRandomKey";
import hasTraversalSegment from "utils/hasTraversalSegment";
import Url from "utils/Url";
import { isSingleDocument } from "./appFile";

interface ServerRequest {
	requestId: string;
	path: string;
	query?: string;
	headers: Record<string, string>;
}

interface ServerResponse {
	status: number;
	path?: string;
	body?: string;
	headers: Record<string, string>;
}

interface PageServer {
	/** Opens the page. Only who knows this URL can read the files. */
	url: string;
	stop: () => Promise<void>;
}

const NOT_FOUND: ServerResponse = {
	status: 404,
	body: "File not found!",
	headers: { "Content-Type": "text/plain" },
};

const FORBIDDEN: ServerResponse = { ...NOT_FOUND, status: 403, body: "" };

/**
 * Serves an HTML file, and the saved files of its folder that it links to, on a
 * port of this device. Other apps can reach the port too, so its URL has a key
 * that the page then sends as a cookie.
 */
export default async function servePage(
	pageUrl: string,
	port: number,
): Promise<PageServer> {
	const key = createRandomKey();
	// Cookies are shared between the ports of a host
	const cookie = `acode-${port}=${key}`;
	const server = await startServer(port);
	server.setOnRequestHandler(async (request: ServerRequest) => {
		const response = hasCookie(request, cookie)
			? await createResponse(pageUrl, request)
			: request.query === key
				? createEntry(cookie)
				: FORBIDDEN;
		server.send(request.requestId, response);
	});
	let stopping: Promise<void> | undefined;
	const stop = () => {
		stopping ??= new Promise((resolve) => {
			server.stop(resolve, (error: unknown) => {
				console.error(error);
				resolve();
			});
		});
		return stopping;
	};
	return { url: `http://127.0.0.1:${port}/?${key}`, stop };
}

function startServer(port: number): Promise<ReturnType<typeof createServer>> {
	return new Promise((resolve, reject) => {
		if (hasServer(port)) throw new Error(`Port ${port} has a server`);
		const server = createServer(port, () => resolve(server), reject);
	});
}

function hasCookie({ headers }: ServerRequest, cookie: string): boolean {
	return headers.cookie?.split("; ").includes(cookie) ?? false;
}

/** Sends the page to a URL without the key, which its links don't have either. */
function createEntry(cookie: string): ServerResponse {
	return {
		status: 302,
		body: "",
		headers: {
			"Content-Type": "text/plain",
			"Cache-Control": "no-store",
			"Set-Cookie": `${cookie}; Path=/; HttpOnly; SameSite=Lax`,
			Location: "/",
		},
	};
}

async function createResponse(
	pageUrl: string,
	request: ServerRequest,
): Promise<ServerResponse> {
	const path = request.path.replace(/^\/+/, "");
	if (hasTraversalSegment(path)) return NOT_FOUND;
	try {
		if (!path) return await createFileResponse(pageUrl, ".html");
		if (isSingleDocument(pageUrl)) return NOT_FOUND;

		const folder = Url.dirname(pageUrl);
		if (!path.endsWith("/") && (await isFolder(Url.joinName(folder, path))))
			return createRedirect(path, request.query);

		const url = await findFile(folder, path);
		return url ? await createFileResponse(url) : NOT_FOUND;
	} catch (error) {
		console.error(error);
		return NOT_FOUND;
	}
}

async function createFileResponse(
	url: string,
	extension = Url.extname(url) || "",
): Promise<ServerResponse> {
	const servedPath = await getServedPath(url);
	// A file from a server is read from the local copy that was just made
	const readableUrl = /^(?:file|content):/.test(url) ? url : servedPath;
	return {
		status: 200,
		// The server decodes the URL of a file, whose name may contain `%` or `#`
		path: url.startsWith("file:") ? Url.safe(url) : servedPath,
		headers: {
			"Content-Type": await getContentType(readableUrl, extension),
			// Shows an edited file the next time it is opened
			"Cache-Control": "no-cache",
		},
	};
}

/**
 * A charset that is sent overrides the one that a page declares, and the page's
 * own applies to the styles and scripts that are sent without one.
 */
async function getContentType(url: string, extension: string): Promise<string> {
	const type = lookup(extension) || "application/octet-stream";
	if (type === "text/css" || type === "text/javascript") return type;
	if (type === "text/html" && (await declaresCharset(url))) return type;
	return contentType(type) || type;
}

/** Browsers look for it in the first 1024 bytes. */
async function declaresCharset(pageUrl: string): Promise<boolean> {
	const content = (await fsOperation(pageUrl).readFile()) as ArrayBuffer;
	const start = new TextDecoder("latin1").decode(content.slice(0, 1024));
	return /<meta[^>]+charset/i.test(start);
}

/** Links in a folder's page are relative to the folder only if its URL ends in a slash. */
function createRedirect(path: string, query?: string): ServerResponse {
	const location = path.split("/").map(encodeURIComponent).join("/");
	return {
		status: 301,
		body: "",
		headers: {
			"Content-Type": "text/plain",
			"Cache-Control": "no-cache",
			Location: `/${location}/${query ? `?${query}` : ""}`,
		},
	};
}

/** Like the preview, finds `about.html` for `about`. */
async function findFile(
	folder: string,
	path: string,
): Promise<string | undefined> {
	const isPage = path.endsWith("/");
	const url = Url.joinName(folder, isPage ? `${path}index.html` : path);
	if (await fsOperation(url).exists()) return url;
	if (isPage || Url.extname(path)) return undefined;
	const pageUrl = Url.joinName(folder, `${path}.html`);
	return (await fsOperation(pageUrl).exists()) ? pageUrl : undefined;
}

async function isFolder(url: string): Promise<boolean> {
	const file = fsOperation(url);
	if (!(await file.exists())) return false;
	return (await file.stat()).isDirectory;
}
