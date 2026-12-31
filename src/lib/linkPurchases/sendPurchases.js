import config from "lib/config";
import platform from "lib/platform";

/** The server takes no more in one request. */
export const GROUP_SIZE = 20;
const REQUEST_TIMEOUT = 60_000;

/**
 * @param {object[]} purchases At most GROUP_SIZE
 * @param {() => void} onanswer Called when the server answers, whatever it says
 * @returns {Promise<{ status: "linked"|"taken"|"pending"|"refused"|"unavailable" }[]>} In the same order
 */
export default async function sendPurchases(purchases, onanswer) {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
	try {
		const response = await fetch(`${config.API_BASE}/purchases/link`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			cache: "no-store",
			body: JSON.stringify({
				purchases: purchases.map(({ productIds, purchaseToken }) => ({
					store: platform.isIOS ? "app_store" : "google_play",
					package: BuildInfo.packageName,
					productId: productIds[0],
					token: purchaseToken,
				})),
			}),
			signal: controller.signal,
		});
		onanswer();
		if (!response.ok)
			throw new Error(`Request failed with status ${response.status}`);
		const { results } = await response.json();
		if (results?.length !== purchases.length)
			throw new Error("Unexpected answer from the server");
		return results;
	} finally {
		clearTimeout(timeout);
	}
}
