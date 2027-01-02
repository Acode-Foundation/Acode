import helpers from "utils/helpers";
import { isWebApp } from "./appFile";
import type { UserApp } from "./types";

/** Below the ports that Android and iOS give to other connections */
const FIRST_PORT = 20000;
const PORT_COUNT = 10000;
const USED_PORTS_NAME = "launcherUsedPorts";
/** Leaves ports for new apps, however many a backup has used up */
const MAX_USED_PORTS = 1000;

/**
 * Gives a web app the port it keeps, so that its page finds its saved data again.
 * Other apps don't get that port later, because an older Android WebView can't
 * delete the data of a deleted app.
 */
export default function withWebAppPort(
	app: UserApp,
	savedApps: UserApp[],
): UserApp {
	if (!isWebApp(app.action)) return app;
	const saved = savedApps.find(({ id }) => id === app.id);
	const { port } = app.action;
	if (isWebAppPort(port) && port === saved?.action.port) return app;

	const usedPorts = getUsedPorts();
	const takenPorts = new Set([
		...usedPorts,
		...savedApps.map(({ action }) => action.port),
	]);
	const newPort =
		isWebAppPort(port) && !takenPorts.has(port) ? port : pickPort(takenPorts);
	localStorage.setItem(
		USED_PORTS_NAME,
		JSON.stringify([...usedPorts, newPort].slice(-MAX_USED_PORTS)),
	);
	return { ...app, action: { ...app.action, port: newPort } };
}

export function isWebAppPort(port: unknown): port is number {
	return (
		Number.isInteger(port) &&
		(port as number) >= FIRST_PORT &&
		(port as number) < FIRST_PORT + PORT_COUNT
	);
}

function pickPort(takenPorts: Set<number | undefined>): number {
	const freePorts = Array.from(
		{ length: PORT_COUNT },
		(item, index) => FIRST_PORT + index,
	).filter((port) => !takenPorts.has(port));
	if (!freePorts.length) throw new Error("No port is free for this app.");
	return freePorts[Math.floor(Math.random() * freePorts.length)];
}

function getUsedPorts(): number[] {
	const ports = helpers.parseJSON(localStorage.getItem(USED_PORTS_NAME) ?? "");
	return Array.isArray(ports) ? ports : [];
}
