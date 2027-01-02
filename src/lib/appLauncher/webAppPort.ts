import { isWebApp } from "./appFile";
import type { UserApp } from "./types";

/** Below the ports that Android and iOS give to other connections */
const FIRST_PORT = 20000;
const PORT_COUNT = 10000;

/** Gives a web app the port it keeps, so that its page finds its saved data again. */
export default function withWebAppPort(
	app: UserApp,
	others: UserApp[],
): UserApp {
	if (!isWebApp(app.action) || isWebAppPort(app.action.port)) return app;
	const usedPorts = others.map(({ action }) => action.port);
	let port: number;
	do port = FIRST_PORT + Math.floor(Math.random() * PORT_COUNT);
	while (usedPorts.includes(port));
	return { ...app, action: { ...app.action, port } };
}

export function isWebAppPort(port: unknown): port is number {
	return (
		Number.isInteger(port) &&
		(port as number) >= FIRST_PORT &&
		(port as number) < FIRST_PORT + PORT_COUNT
	);
}
