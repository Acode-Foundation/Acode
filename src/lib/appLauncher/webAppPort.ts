import helpers from "utils/helpers";
import { isWebApp } from "./appFile";
import type { UserApp } from "./types";

/** Below the ports that Android and iOS give to other connections */
const FIRST_PORT = 20000;
const PORT_COUNT = 10000;
const USED_PORTS_NAME = "launcherUsedPorts";

/**
 * Gives a web app the port it keeps, so that its page finds its saved data again.
 * No other app gets that port later, because an older Android WebView can't
 * delete the data of a deleted app.
 */
export default function withWebAppPort(
	app: UserApp,
	savedApps: UserApp[],
): UserApp {
	if (!isWebApp(app.action)) return app;
	const saved = savedApps.find(({ id }) => id === app.id);
	let { port } = app.action;
	if (isWebAppPort(port) && port === saved?.action.port) return app;

	const usedPorts = getUsedPorts();
	const takenPorts = [...usedPorts, ...savedApps.map((app) => app.action.port)];
	while (!isWebAppPort(port) || takenPorts.includes(port))
		port = FIRST_PORT + Math.floor(Math.random() * PORT_COUNT);
	localStorage.setItem(USED_PORTS_NAME, JSON.stringify([...usedPorts, port]));
	return { ...app, action: { ...app.action, port } };
}

export function isWebAppPort(port: unknown): port is number {
	return (
		Number.isInteger(port) &&
		(port as number) >= FIRST_PORT &&
		(port as number) < FIRST_PORT + PORT_COUNT
	);
}

function getUsedPorts(): number[] {
	const ports = helpers.parseJSON(localStorage.getItem(USED_PORTS_NAME) ?? "");
	return Array.isArray(ports) ? ports : [];
}
