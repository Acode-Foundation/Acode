import helpers from "utils/helpers";
import config from "./config";
import platform from "./platform";

const STORAGE_KEY = "watched_purchases";
const CHECK_INTERVAL = 60_000;
/** Google Play may not list a purchase yet in the moment it was made. */
const MIN_AGE = 15_000;
const listeners = new Set();
let timer;

/**
 * @typedef {object} WatchedPurchase
 * @property {string} productId
 * @property {string} name What the user bought
 * @property {string} [pluginId]
 * @property {string} [purchaseToken]
 * @property {boolean} pending Whether the payment is still being processed
 */

/**
 * Remembers a purchase, because Google Play doesn't tell the app when a pending
 * payment fails or when the money is given back.
 * @param {WatchedPurchase} purchase
 */
export function watchPurchase(purchase) {
	// The App Store doesn't list pending purchases, so all would seem to fail.
	if (platform.isIOS) return;
	const { productId, pending } = purchase;
	const items = list();
	const previous = items.find((item) => item.productId === productId);
	save([
		...items.filter((item) => item !== previous),
		{ ...purchase, since: Date.now() },
	]);
	schedule();
	if (previous?.pending && !pending) announce(purchase, "purchased");
}

/**
 * @param {(purchase: WatchedPurchase, state: "purchased"|"failed"|"refunded") => void} listener
 * Called when a pending payment succeeds or fails, and when a purchase is taken back
 * @returns {() => void} Unsubscribe
 */
export function onPurchaseChange(listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Checks now, whenever the app is opened again, and often while a payment is pending. */
export default function startPurchaseWatch() {
	document.addEventListener("resume", check);
	schedule();
	return check();
}

async function check() {
	// Offline, Google Play may answer with an old or an empty list.
	if (!navigator.onLine || !list().some(isDue)) return;
	try {
		const purchases = await helpers.promisify(iap.getPurchases);
		for (const item of list().filter(isDue)) {
			await compare(
				item,
				purchases.find(({ productIds }) => productIds.includes(item.productId)),
			);
		}
	} catch (error) {
		console.warn("Unable to check purchases", error);
	}
}

async function compare(item, purchase) {
	if (purchase) {
		const { purchaseState, purchaseToken } = purchase;
		if (item.pending && purchaseState === iap.PURCHASE_STATE_PURCHASED)
			watchPurchase({ ...item, purchaseToken, pending: false });
		return;
	}
	const isGone = item.pending || !item.pluginId || (await isTakenBack(item));
	if (!forget(item) || !isGone) return;
	announce(item, item.pending ? "failed" : "refunded");
}

/**
 * Asks the server, because Google Play also leaves out what another Google
 * account of the user bought.
 */
async function isTakenBack({ pluginId, purchaseToken }) {
	const query = new URLSearchParams({
		token: purchaseToken,
		package: BuildInfo.packageName,
	});
	const { status } = await fetch(
		`${config.API_BASE}/plugin/download/${pluginId}?${query}`,
		{ method: "HEAD" },
	);
	if (status === 429 || status >= 500)
		throw new Error(`The server can't tell right now (${status})`);
	return status === 403;
}

/** @returns {boolean} false if another check or a new purchase was faster */
function forget({ productId, since }) {
	const items = list();
	const remaining = items.filter(
		(item) => item.productId !== productId || item.since !== since,
	);
	if (remaining.length === items.length) return false;
	save(remaining);
	schedule();
	return true;
}

function announce(purchase, state) {
	for (const listener of [...listeners]) listener(purchase, state);
}

function schedule() {
	if (list().some(({ pending }) => pending)) {
		timer ??= setInterval(check, CHECK_INTERVAL);
		return;
	}
	clearInterval(timer);
	timer = undefined;
}

function isDue({ since }) {
	return Date.now() - since >= MIN_AGE;
}

function list() {
	return helpers.parseJSON(localStorage.getItem(STORAGE_KEY)) || [];
}

function save(items) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}
