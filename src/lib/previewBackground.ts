import background from "./background";

const SOURCE = "preview";
const IDLE_LIMIT = 10 * 60 * 1000;
const AWAY_LIMIT = 60 * 60 * 1000;
let idleTimer: ReturnType<typeof setTimeout>;
let leftAt = Number.POSITIVE_INFINITY;

document.addEventListener("appbackground", () => {
	leftAt = Date.now();
});
document.addEventListener("appforeground", () => {
	leftAt = Number.POSITIVE_INFINITY;
});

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

	/**
	 * Restarts the idle limit, unless the user or the limit already ended it.
	 * Any app can request the page, so requests stop counting once the user has been away for long.
	 */
	recordRequest(): void {
		if (background.isEnabled(SOURCE) && Date.now() - leftAt < AWAY_LIMIT)
			restartIdleTimer();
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
