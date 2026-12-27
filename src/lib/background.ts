interface BackgroundOptions {
	/** Shown in the Android notification and the iOS Live Activity. */
	title?: string;
	summary?: string;
	/** Needs the background only while a terminal command runs, not for its own work. */
	whileCommandsRun?: boolean;
}

const sources = new Map<string, BackgroundOptions>();
let applied = "";
let pending: Promise<unknown>;
let watching = false;
let away = false;
let halted = false;
let paused = false;

document.addEventListener("appbackground", () => moveApp(true));
document.addEventListener("appforeground", () => moveApp(false));

/**
 * Keeps Acode running behind other apps while at least one source needs it.
 * `pause` and `resume` are not fired meanwhile, unless the system stops Acode anyway.
 */
export default {
	/** Records `source`. The first one turns background running on. */
	async enable(source: string, options: BackgroundOptions = {}): Promise<void> {
		if (typeof source !== "string" || !source)
			throw new TypeError("A background source name is required.");
		sources.set(source, options);
		try {
			await apply();
		} catch (error) {
			if (sources.get(source) === options) sources.delete(source);
			announce();
			throw error;
		}
	},

	/** Removes `source`. The last one turns background running off. */
	async disable(source: string): Promise<void> {
		if (sources.delete(source)) await apply();
	},

	/** Whether `source`, or any source when omitted, has background running on. */
	isEnabled(source?: string): boolean {
		return source === undefined ? sources.size > 0 : sources.has(source);
	},
};

async function apply(): Promise<void> {
	announce();
	if (!watching) {
		watching = true;
		Executor!.watchBackground(handleStop);
	}
	const labels = [...sources.values()];
	const state = [
		labels.some(({ whileCommandsRun }) => !whileCommandsRun),
		labels.flatMap(({ title }) => title || []).join(", "),
		labels.flatMap(({ summary }) => summary || []).join(", "),
	] as const;
	const next = JSON.stringify(state);
	if (next !== applied) {
		applied = next;
		pending = Executor!.setBackground(...state);
	}
	try {
		await pending;
	} catch (error) {
		if (applied === next) applied = "";
		throw error;
	}
}

function handleStop(reason: "exit" | "suspend"): void {
	if (reason === "exit") {
		sources.clear();
		applied = "";
	} else halted = true;
	announce();
}

function moveApp(isAway: boolean): void {
	away = isAway;
	halted = false;
	announce();
}

function announce(): void {
	const running = sources.size > 0 && !halted;
	if (away ? paused || running : !paused) return;
	paused = away;
	Bridge.fireDocumentEvent(paused ? "pause" : "resume");
}
