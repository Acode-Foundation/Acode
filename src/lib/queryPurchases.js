const QUERY_TIMEOUT = 5000;

/**
 * Asks the store what this device owns. Connects first, because Google Play can
 * drop the connection at any time.
 * @returns {Promise<object[]>}
 */
export default function queryPurchases() {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error("Purchase query timed out")),
			QUERY_TIMEOUT,
		);
		const fail = (error) => {
			clearTimeout(timer);
			reject(error);
		};
		const query = () =>
			iap.getPurchases((purchases) => {
				clearTimeout(timer);
				resolve(purchases || []);
			}, fail);
		try {
			// Restrictions on new payments must not block existing StoreKit receipts.
			iap.startConnection(query, query);
		} catch (error) {
			fail(error);
		}
	});
}
