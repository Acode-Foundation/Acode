import { loadTerminalManager } from "./loader";

const CONNECTION_TIMEOUT = 5000;
const CHECK_INTERVAL = 50;

/**
 * Opens a new terminal and runs a command in it.
 * @param {string} command
 * @param {object} options see `TerminalManager.createTerminal`
 */
export default async function runInTerminal(command, options) {
	const TerminalManager = await loadTerminalManager();
	const terminal = await TerminalManager.createTerminal(options);
	if (!terminal?.component) return;
	await waitForConnection(terminal.component);
	terminal.component.write(`${command}\n`);
}

function waitForConnection(component) {
	return new Promise((resolve, reject) => {
		const startTime = Date.now();
		check();

		function check() {
			if (component.isConnected) resolve();
			else if (Date.now() - startTime > CONNECTION_TIMEOUT)
				reject(new Error("Terminal connection timeout"));
			else setTimeout(check, CHECK_INTERVAL);
		}
	});
}
