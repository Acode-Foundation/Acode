import webview from "lib/webview";
import nativeWebview from "native/webview";
import checkFileExists from "./checkFileExists";
import servePage from "./servePage";
import type { UserApp } from "./types";

let opening: Promise<void> = Promise.resolve();
let closeOpenApp = async () => {};

/** Opens an HTML file like an app of its own, in place of the one that is open. */
export default function openWebApp(app: UserApp): Promise<void> {
	return runInTurn(async () => {
		await closeOpenApp();
		try {
			await showWebApp(app);
		} catch (error) {
			await closeOpenApp();
			throw error;
		}
	});
}

/** Closes the web app that is open, if there is one. */
export function closeWebApp(): Promise<void> {
	return runInTurn(() => closeOpenApp());
}

/** Deletes what the app's page saved, such as its localStorage. */
export async function deleteWebAppData(id: string): Promise<void> {
	await closeOpenApp();
	await nativeWebview.clearProfile(getProfileName(id));
}

function runInTurn(change: () => Promise<void>): Promise<void> {
	const changed = opening.then(change);
	opening = changed.catch(() => {});
	return changed;
}

async function showWebApp({ id, title, action }: UserApp): Promise<void> {
	await checkFileExists(action);

	const port = action.port as number;
	const stopServer = await startServer(action.value, port, title);
	closeOpenApp = stopServer;
	const view = await webview.create({
		mode: webview.modes.FULLSCREEN,
		standalone: true,
		title,
		profileName: getProfileName(id),
		allowDownloads: true,
	});
	closeOpenApp = async () => {
		// The user may be closing it at the same time
		if (!view.isDestroyed) await view.destroy().catch(console.error);
		await stopServer();
	};
	view.on(webview.events.CLOSED, stopServer);
	view.on(webview.events.RENDER_PROCESS_GONE, stopServer);
	await view.loadURL(`http://127.0.0.1:${port}/`);
}

async function startServer(
	pageUrl: string,
	port: number,
	title: string,
): Promise<() => Promise<void>> {
	try {
		return await servePage(pageUrl, port);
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
