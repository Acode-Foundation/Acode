const STORAGE_KEY = "proPrompt";
const DAY = 24 * 60 * 60 * 1000;
const MIN_DAYS_SINCE_FIRST_AD = 7;
const MIN_ADS_BETWEEN_VIEWS = 3;
/** Days to wait after each view of the Pro page. The last one repeats. */
const COOLDOWN_DAYS = [30, 60, 120];

/**
 * Decides when the Pro page may take the place of a full-screen ad, so that
 * free users are never interrupted more often than they already are.
 */
export default {
	isDue() {
		return shouldPrompt(readState(), Date.now());
	},
	recordAd() {
		const state = readState();
		writeState({ ...state, ads: state.ads + 1 });
	},
	/** Views count however the page was opened. */
	recordView() {
		const state = readState();
		writeState({
			...state,
			ads: 0,
			views: state.views + 1,
			lastView: Date.now(),
		});
	},
};

/**
 * @param {ProPromptState} state
 * @param {number} now
 * @returns {boolean}
 */
export function shouldPrompt({ firstAd, ads, views, lastView }, now) {
	if (ads < MIN_ADS_BETWEEN_VIEWS) return false;
	if (now - firstAd < MIN_DAYS_SINCE_FIRST_AD * DAY) return false;
	if (!views) return true;
	const cooldown = COOLDOWN_DAYS[Math.min(views, COOLDOWN_DAYS.length) - 1];
	return now - lastView >= cooldown * DAY;
}

/**
 * @typedef {object} ProPromptState
 * @property {number} firstAd
 * @property {number} ads Full-screen ads shown since the last view
 * @property {number} views
 * @property {number} lastView
 */

/** @returns {ProPromptState} */
function readState() {
	const state = { firstAd: Date.now(), ads: 0, views: 0, lastView: 0 };
	try {
		return { ...state, ...JSON.parse(localStorage.getItem(STORAGE_KEY)) };
	} catch (error) {
		console.error("Corrupt Pro prompt state", error);
		return state;
	}
}

/** @param {ProPromptState} state */
function writeState(state) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch (error) {
		console.error("Failed to store Pro prompt state", error);
	}
}
