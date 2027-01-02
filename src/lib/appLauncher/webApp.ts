import webview from "lib/webview";
import nativeWebview from "native/webview";
import { escapeHtml } from "utils/codeHighlight";
import checkFileExists from "./checkFileExists";
import { createLauncherLink } from "./link";
import servePage from "./servePage";
import type { UserApp } from "./types";

let opening: Promise<void> = Promise.resolve();
let closeOpenApp = async () => {};
let openAppId: string | undefined;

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

/** Tells whether an app is open, once those that are opening or closing are done. */
export async function isWebAppOpen(id: string): Promise<boolean> {
	await opening;
	return openAppId === id;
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
	const server = await startServer(action.value, port, title);
	closeOpenApp = server.stop;
	const view = await webview.create({
		mode: webview.modes.FULLSCREEN,
		standalone: true,
		title,
		profileName: getProfileName(id),
		launchLink: createLauncherLink(id),
		launchOrigin: new URL(server.url).origin,
		allowDownloads: true,
		geolocation: true,
	});
	const end = () => {
		if (openAppId === id) openAppId = undefined;
		return server.stop();
	};
	closeOpenApp = async () => {
		// The user may be closing it at the same time
		if (!view.isDestroyed) await view.destroy().catch(console.error);
		await end();
	};
	view.on(webview.events.CLOSED, end);
	view.on(webview.events.RENDER_PROCESS_GONE, end);
	openAppId = id;
	await view.loadURL(server.url);
}

async function startServer(
	pageUrl: string,
	port: number,
	title: string,
): ReturnType<typeof servePage> {
	try {
		return await servePage(pageUrl, port);
	} catch (error) {
		console.error(error);
		throw new Error(
			strings["launcher:port-in-use"]
				.replace("{port}", String(port))
				.replace("{name}", () => escapeHtml(title)),
		);
	}
}

function getProfileName(id: string): string {
	return `launcher-${id}`;
}
