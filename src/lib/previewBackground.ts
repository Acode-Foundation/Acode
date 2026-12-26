import background from "./background";

const SOURCE = "preview";
const IDLE_LIMIT = 10 * 60 * 1000;
let idleTimer: ReturnType<typeof setTimeout>;

/** Keeps the preview server answering an external browser until it goes unused. */
export default {
	/** Call before the browser opens: Android refuses it once Acode is behind. */
	async start(port: number, filename: string): Promise<void> {
		try {
			await background.enable(SOURCE, {
				title: `127.0.0.1:${port}`,
				summary: filename,
			});
			restartIdleTimer();
		} catch (error) {
			console.error("Failed to keep the preview running:", error);
		}
	},

	/** Restarts the idle limit, unless the user or the limit already ended it. */
	recordRequest(): void {
		if (background.isEnabled(SOURCE)) restartIdleTimer();
	},

	stop,
};

function restartIdleTimer(): void {
	clearTimeout(idleTimer);
	idleTimer = setTimeout(stop, IDLE_LIMIT);
}

function stop(): void {
	clearTimeout(idleTimer);
	background.disable(SOURCE).catch(console.error);
}
