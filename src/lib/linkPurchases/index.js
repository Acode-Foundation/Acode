import auth, { loginEvents } from "lib/auth";
import config from "lib/config";
import platform from "lib/platform";
import PRO_PRODUCT_ID from "lib/proProductId";
import { onPurchaseChange } from "lib/purchaseWatch";
import queryPurchases from "lib/queryPurchases";
import answers from "./answers";
import sendPurchases, { GROUP_SIZE } from "./sendPurchases";

const RETRY_INTERVAL = 15 * 60_000;
const DAY = 24 * 60 * 60_000;
/** Purchases of this session, because Google Play may not list them at once. */
const bought = new Map();
let running = null;
let isRequested = false;
let isSettled = false;
let isOutdated = false;
let answeredAt = 0;

/**
 * Links what was bought in the store to the signed-in account, so that it also
 * works on other devices. Never rejects: what fails is tried again later.
 * @param {object} [purchase] One that was just made
 * @returns {Promise<void>}
 */
export default function linkPurchases(purchase) {
	if (purchase) bought.set(getIdentity(purchase), purchase);
	isRequested = true;
	running ??= run();
	return running;
}

/**
 * Waits for a run that is under way or due, without repeating a recent one.
 * @returns {Promise<void>}
 */
export async function finishLinking() {
	retry();
	await running;
}

/** Links now, after every login, and when a payment goes through later. */
export function startPurchaseLinking() {
	if (typeof iap === "undefined") return;
	loginEvents.addListener(() => {
		// Another account may have released a purchase since the last login.
		isOutdated = true;
		linkPurchases();
	});
	onPurchaseChange((purchase, state) => {
		if (state === "purchased") linkPurchases();
	});
	// On Android this would come before the plugin's order is saved, which the server needs.
	if (platform.isIOS) {
		iap.addPurchaseUpdatedListener((purchases) => {
			if (purchases?.some(isLinkable)) linkPurchases();
		});
	}
	document.addEventListener("resume", retry);
	window.addEventListener("online", retry);
	linkPurchases();
}

function retry() {
	if (isSettled || Date.now() - answeredAt < RETRY_INTERVAL) return;
	linkPurchases();
}

async function run() {
	while (isRequested) {
		isRequested = false;
		isSettled = false;
		// Not at the login itself, because a run may still have been saving answers then.
		if (isOutdated) answers.forget();
		isOutdated = false;
		try {
			isSettled = await link();
		} catch (error) {
			console.warn("Unable to link purchases", error);
		}
	}
	running = null;
}

/** @returns {Promise<boolean>} Whether every purchase has its final answer */
async function link() {
	// Offline, Google Play may answer with an old or an empty list.
	if (typeof iap === "undefined" || !navigator.onLine) return false;
	const user = await auth.getLoggedInUser();
	if (!user) return false;

	const purchases = await getPurchases();
	const known = answers.read(user, purchases);
	const open = [...purchases].filter(([identity]) => !known[identity]);
	answers.save(user, known);

	let isComplete = true;
	let isLinked = false;
	for (let start = 0; start < open.length; start += GROUP_SIZE) {
		const group = open.slice(start, start + GROUP_SIZE);
		const results = await sendPurchases(
			group.map(([, purchase]) => purchase),
			() => {
				answeredAt = Date.now();
			},
		);
		// The answers belong to the account that was signed in when they were made.
		if ((await auth.getLoggedInUser())?.id !== user.id) return false;
		group.forEach(([identity, purchase], index) => {
			const { status } = results[index];
			if (status === "linked") isLinked = true;
			if (isFinal(status, purchase)) known[identity] = status;
			else isComplete = false;
		});
		answers.save(user, known);
	}
	// Settings sync looks there for Pro.
	if (isLinked) await auth.getLoggedInUser(true);
	return isComplete;
}

async function getPurchases() {
	const purchases = [...bought.values(), ...(await queryPurchases())];
	return new Map(
		purchases
			.filter(isLinkable)
			.map((purchase) => [getIdentity(purchase), purchase]),
	);
}

/** Sponsorships are used up at once, and plugins are only sold on Google Play. */
function isLinkable({ purchaseState, purchaseToken, productIds }) {
	const [productId] = productIds || [];
	return (
		purchaseState === iap.PURCHASE_STATE_PURCHASED &&
		Boolean(productId && purchaseToken) &&
		(platform.pluginPurchases
			? !config.SKU_LIST.includes(productId)
			: productId === PRO_PRODUCT_ID)
	);
}

function getIdentity({ transactionId, purchaseToken }) {
	// The App Store signs the same purchase anew each time.
	return platform.isIOS ? transactionId : purchaseToken;
}

function isFinal(status, { purchaseTime }) {
	if (status === "linked" || status === "taken") return true;
	// Google may not know a new purchase yet when the server asks for it.
	return status === "refused" && Date.now() - purchaseTime > DAY;
}
