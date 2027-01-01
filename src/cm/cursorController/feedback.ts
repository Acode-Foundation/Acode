import config from "lib/config";
import appSettings from "lib/settings";
import exec from "native/exec";
import haptic from "utils/haptic";

export type CursorFeedback =
	| "tick"
	| "edge"
	| "select"
	| "start"
	| "end"
	| "confirm";

const TICK_INTERVAL_MS = 35;
const STRONG_FEEDBACK: CursorFeedback[] = ["edge", "select", "confirm"];

let lastTickTime = 0;

export default function cursorFeedback(kind: CursorFeedback): void {
	if (appSettings.value.cursorControllerHaptics) playFeedback(kind);
}

/**
 * Android plays the matching system haptic constant natively. Elsewhere the
 * app's generic haptic stands in, with ticks throttled so quick drags don't buzz.
 */
export function playFeedback(kind: CursorFeedback): void {
	if (!appSettings.value.vibrateOnTap) return;

	const platformId = window.Bridge?.platformId;
	if (platformId === "android") {
		try {
			exec(null, null, "CursorController", "feedback", [kind]);
		} catch (error) {
			console.error("Haptic feedback failed", error);
		}
		return;
	}

	if (kind === "start" || kind === "end") return;
	if (platformId !== "ios" && !STRONG_FEEDBACK.includes(kind)) return;
	if (kind === "tick") {
		const now = performance.now();
		if (now - lastTickTime < TICK_INTERVAL_MS) return;
		lastTickTime = now;
	}
	haptic(config.VIBRATION_TIME);
}
