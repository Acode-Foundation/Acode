import PRO_PRODUCT_ID from "lib/proProductId";

const STORAGE_KEY = "linked_purchases";

/** The final answers of the server, so that nothing is sent again at every start. */
export default { read, save, forget };

/**
 * @param {{ id: number, acode_pro?: number }} user
 * @param {Map<string, object>} purchases What the store lists, by identity
 * @returns {Record<string, string>} Answers for these purchases and this account
 */
function read(user, purchases) {
	const saved = readSaved();
	if (saved?.userId !== user.id) return {};
	return Object.fromEntries(
		Object.entries(saved.answers).filter(([identity, status]) => {
			const purchase = purchases.get(identity);
			if (!purchase) return false;
			// A refund takes Pro off the account, and the store can reverse it.
			const isMissing =
				status === "linked" &&
				purchase.productIds[0] === PRO_PRODUCT_ID &&
				!user.acode_pro;
			return !isMissing;
		}),
	);
}

function readSaved() {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY));
	} catch (error) {
		console.warn("Corrupt linked purchases", error);
		return null;
	}
}

function save(user, answers) {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ userId: user.id, answers }),
		);
	} catch (error) {
		console.warn("Unable to remember linked purchases", error);
	}
}

function forget() {
	localStorage.removeItem(STORAGE_KEY);
}
