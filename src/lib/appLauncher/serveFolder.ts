import fsOperation from "fileSystem";
import getServedPath from "lib/getServedPath";
import { contentType } from "mime-types";
import createServer from "native/server";
import hasTraversalSegment from "utils/hasTraversalSegment";
import Url from "utils/Url";

interface ServerRequest {
	requestId: string;
	path: string;
	query?: string;
}

interface ServerResponse {
	status: number;
	path?: string;
	body?: string;
	headers: Record<string, string>;
}

const NOT_FOUND: ServerResponse = {
	status: 404,
	body: "File not found!",
	headers: { "Content-Type": "text/plain" },
};

/**
 * Serves the saved files of a folder on a port of this device.
 * @returns a function that stops the server
 */
export default async function serveFolder(
	folder: string,
	port: number,
): Promise<() => Promise<void>> {
	const server = await startServer(port);
	server.setOnRequestHandler(async (request: ServerRequest) => {
		const response = await createResponse(folder, request);
		server.send(request.requestId, response);
	});
	let stopping: Promise<void> | undefined;
	return () => {
		stopping ??= new Promise((resolve) => {
			server.stop(resolve, (error: unknown) => {
				console.error(error);
				resolve();
			});
		});
		return stopping;
	};
}

function startServer(port: number): Promise<ReturnType<typeof createServer>> {
	return new Promise((resolve, reject) => {
		const server = createServer(port, () => resolve(server), reject);
	});
}

async function createResponse(
	folder: string,
	request: ServerRequest,
): Promise<ServerResponse> {
	const path = request.path.replace(/^\/+/, "");
	if (hasTraversalSegment(path)) return NOT_FOUND;
	try {
		if (path && !path.endsWith("/") && (await isFolder(Url.join(folder, path))))
			return createRedirect(path, request.query);

		const url = await findFile(folder, path);
		if (!url) return NOT_FOUND;
		return {
			status: 200,
			path: await getServedPath(url),
			headers: {
				"Content-Type":
					contentType(Url.extname(url) || "") || "application/octet-stream",
				// Shows an edited file the next time it is opened
				"Cache-Control": "no-cache",
			},
		};
	} catch (error) {
		console.error(error);
		return NOT_FOUND;
	}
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
	const isPage = !path || path.endsWith("/");
	const url = Url.join(folder, isPage ? `${path}index.html` : path);
	if (await fsOperation(url).exists()) return url;
	if (isPage || Url.extname(path)) return undefined;
	const pageUrl = Url.join(folder, `${path}.html`);
	return (await fsOperation(pageUrl).exists()) ? pageUrl : undefined;
}

async function isFolder(url: string): Promise<boolean> {
	const file = fsOperation(url);
	if (!(await file.exists())) return false;
	return (await file.stat()).isDirectory;
}
