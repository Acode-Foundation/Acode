import fsOperation from "fileSystem";
import webview from "lib/webview";
import nativeWebview from "native/webview";
import Url from "utils/Url";
import serveFolder from "./serveFolder";
import type { UserApp } from "./types";

let opening: Promise<void> = Promise.resolve();
let closeOpenProject = async () => {};

/** Opens a project's page like an app of its own, in place of the one that is open. */
export default function openProject(app: UserApp): Promise<void> {
	const opened = opening.then(async () => {
		await closeOpenProject();
		try {
			await showProject(app);
		} catch (error) {
			await closeOpenProject();
			throw error;
		}
	});
	opening = opened.catch(() => {});
	return opened;
}

export function hasIndexPage(folder: string): Promise<boolean> {
	return fsOperation(Url.join(folder, "index.html")).exists();
}

/** Deletes what the project's page saved, such as its localStorage. */
export async function deleteProjectData(id: string): Promise<void> {
	await closeOpenProject();
	await nativeWebview.clearProfile(getProfileName(id));
}

async function showProject({ id, title, action }: UserApp): Promise<void> {
	if (!(await hasIndexPage(action.value)))
		throw new Error(strings["launcher:no-index-page"]);

	const port = action.port as number;
	const stopServer = await startServer(action.value, port, title);
	closeOpenProject = stopServer;
	const view = await webview.create({
		mode: webview.modes.FULLSCREEN,
		standalone: true,
		title,
		profileName: getProfileName(id),
		allowDownloads: true,
	});
	closeOpenProject = async () => {
		// The user may be closing it at the same time
		if (!view.isDestroyed) await view.destroy().catch(console.error);
		await stopServer();
	};
	view.on(webview.events.CLOSED, stopServer);
	view.on(webview.events.RENDER_PROCESS_GONE, stopServer);
	await view.loadURL(`http://127.0.0.1:${port}/`);
}

async function startServer(
	folder: string,
	port: number,
	title: string,
): Promise<() => Promise<void>> {
	try {
		return await serveFolder(folder, port);
	} catch (error) {
		console.error(error);
		throw new Error(
			strings["launcher:port-in-use"]
				.replace("{name}", title)
				.replace("{port}", String(port)),
		);
	}
}

function getProfileName(id: string): string {
	return `launcher-${id}`;
}
