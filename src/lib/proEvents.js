import config from "./config";
import platform from "./platform";

const STORAGE_KEY = "proVisit";
const CREDIT_WINDOW = 7 * 24 * 60 * 60 * 1000;

let tapped = false;

/**
 * Anonymous counts of how the Pro page performs. Taps and purchases are
 * credited to the place where the user first saw the page in the last week,
 * which is remembered on the device only.
 */
export default {
	/** @param {ProSource} source */
	recordView(source) {
		tapped = false;
		if (!readVisit()) writeVisit({ source, at: Date.now() });
		send("view", source);
	},
	/** Counted once each time the page is opened. */
	recordTap() {
		if (tapped) return;
		tapped = true;
		send("tap", readVisit()?.source);
	},
	/** Marks that Pro, once enabled, was bought rather than restored. */
	expectPurchase() {
		const source = readVisit()?.source || "other";
		// A payment started at the end of the week can take days to confirm.
		writeVisit({ source, at: Date.now(), buying: true });
	},
	recordProEnabled() {
		const visit = readVisit();
		if (!visit?.buying) return;
		localStorage.removeItem(STORAGE_KEY);
		send("purchase", visit.source);
	},
};

/** @typedef {"ad"|"settings"|"theme"|"icon"|"other"} ProSource */

/** @returns {{ source: ProSource, at: number, buying?: boolean } | null} */
function readVisit() {
	try {
		const visit = JSON.parse(localStorage.getItem(STORAGE_KEY));
		return visit && Date.now() - visit.at < CREDIT_WINDOW ? visit : null;
	} catch (error) {
		console.error("Corrupt Pro visit", error);
		return null;
	}
}

function writeVisit(visit) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(visit));
	} catch (error) {
		console.error("Failed to store the Pro visit", error);
	}
}

async function send(event, source = "other") {
	if (globalThis.BuildInfo?.debug) return;
	try {
		await fetch(`${config.API_BASE}/pro-events`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			credentials: "omit",
			body: JSON.stringify({
				event,
				source,
				platform: platform.isIOS ? "iOS" : "Android",
			}),
		});
	} catch (error) {
		console.warn("Unable to count a Pro page event", error);
	}
}
