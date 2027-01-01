import background from "lib/background";
import { getTerminalSettings } from "./terminalDefaults";

const SOURCE = "terminal";
let openTerminals = new Map();

/** Lets running commands continue while another app is in front, or stops that. */
export function applyBackgroundSessions(
	enabled = getTerminalSettings().backgroundSessions,
) {
	const update = enabled
		? Executor.moveToForeground()
		: Executor.moveToBackground();
	update.catch(reportError);
	syncBackgroundSource(openTerminals, enabled);
}

/** Needs the background while a local terminal is running, labelled with the running terminals. */
export function syncBackgroundSource(
	terminals,
	enabled = getTerminalSettings().backgroundSessions,
) {
	openTerminals = terminals;
	const names = [...terminals.values()]
		.filter(({ component }) => isRunning(component))
		.map(({ file }) => file.filename);
	const update =
		enabled && names.length
			? background.enable(SOURCE, {
					title: strings["terminals running"].replace("{count}", names.length),
					summary: names.join(", "),
					// An Android terminal is a process the system would otherwise freeze or kill.
					whileCommandsRun: IS_IOS,
				})
			: background.disable(SOURCE);
	update.catch(reportError);
}

function isRunning({ remoteSsh, serverMode, isConnected }) {
	if (remoteSsh) return false;
	// iOS checks for running commands itself, and a tab there can lose its connection
	// in the background while its shell runs on.
	return IS_IOS || (serverMode && isConnected);
}

function reportError(error) {
	console.error("Failed to update background sessions:", error);
}
