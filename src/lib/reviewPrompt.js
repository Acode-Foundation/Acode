import platform from "lib/platform";
import review from "native/review";
import { isPlayStoreInstall } from "utils/installSource";

const STORAGE_KEY = "reviewPrompt";
const DAY = 24 * 60 * 60 * 1000;
const MIN_DAYS_SINCE_FIRST_USE = 7;
const MIN_ACTIVE_DAYS = 5;
const MIN_SAVES = 15;
const COOLDOWN_DAYS = 120;
const MAX_PROMPTS = 3;
// Lets the "file saved" feedback land before the review sheet covers it.
const PROMPT_DELAY = 1500;

let promptedThisSession = false;
let promptScheduled = false;

export default {
	recordLaunch,
	recordSave,
};

/**
 * Whether the user has used the app enough, and recently enough been left
 * alone, to be shown the store's review sheet.
 * @param {ReviewState} state
 * @param {number} now
 * @returns {boolean}
 */
export function shouldPrompt(state, now) {
	if (state.rated) return false;
	if (state.prompts >= MAX_PROMPTS) return false;
	if (now - state.firstUse < MIN_DAYS_SINCE_FIRST_USE * DAY) return false;
	if (state.activeDays < MIN_ACTIVE_DAYS) return false;
	if (state.saves < MIN_SAVES) return false;
	return now - state.lastPrompt >= COOLDOWN_DAYS * DAY;
}

function recordLaunch() {
	if (!isSupported()) return;
	const state = readState();
	if (countActiveDay(state)) writeState(state);
}

function recordSave() {
	if (!isSupported()) return;
	const state = readState();
	countActiveDay(state);
	state.saves += 1;
	writeState(state);
	if (promptedThisSession || promptScheduled) return;
	if (!shouldPrompt(state, Date.now())) return;
	promptScheduled = true;
	setTimeout(prompt, PROMPT_DELAY);
}

async function prompt() {
	promptScheduled = false;
	if (document.hidden) return;
	promptedThisSession = true;
	try {
		await review.request();
	} catch (error) {
		console.error("In-app review failed", error);
		return;
	}
	const state = readState();
	state.prompts += 1;
	state.lastPrompt = Date.now();
	writeState(state);
}

/**
 * Counts today as an active day if it isn't already. The app often resumes
 * from the background without relaunching, so saves count the day too.
 * @param {ReviewState} state
 * @returns {boolean} Whether the state changed
 */
function countActiveDay(state) {
	const today = new Date().toDateString();
	if (state.lastActiveDay === today) return false;
	state.lastActiveDay = today;
	state.activeDays += 1;
	return true;
}

function isSupported() {
	return platform.isIOS || isPlayStoreInstall();
}

/**
 * @typedef {object} ReviewState
 * @property {number} firstUse
 * @property {string} lastActiveDay
 * @property {number} activeDays
 * @property {number} saves
 * @property {number} prompts
 * @property {number} lastPrompt
 * @property {boolean} rated
 */

/** @returns {ReviewState} */
function readState() {
	const state = {
		firstUse: Date.now(),
		lastActiveDay: "",
		activeDays: 0,
		saves: 0,
		prompts: 0,
		lastPrompt: 0,
		rated: false,
		...readStoredState(),
	};
	if (!state.rated) state.rated = hasLegacyRating();
	return state;
}

/** @returns {Partial<ReviewState>} */
function readStoredState() {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
	} catch (error) {
		console.error("Corrupt review prompt state", error);
		return {};
	}
}

function hasLegacyRating() {
	return localStorage.getItem("dontAskForRating") === "true";
}

/** @param {ReviewState} state */
function writeState(state) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch (error) {
		console.error("Failed to store review prompt state", error);
	}
}
