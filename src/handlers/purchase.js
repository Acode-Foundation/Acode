import alert from "dialogs/alert";
import linkPurchases from "lib/linkPurchases";
import { watchPurchase } from "lib/purchaseWatch";
import helpers from "utils/helpers";

/**
 * @param {(purchase?: object) => void} onpurchase
 * @param {(error: unknown) => void} onerror
 * @param {string} productId
 * @param {{ name: string, pluginId?: string }} product What the user buys, to tell them
 * if the payment fails or is taken back
 * @returns {[(purchases: object[]) => void, (error: unknown) => void, () => Promise<boolean>]}
 * The listeners for the store, and `resume`, which goes on with a purchase that was
 * already made and says whether there is one, so that nobody pays twice
 */
export default function purchaseListener(
	onpurchase,
	onerror,
	productId,
	product,
) {
	return [onupdate, onfail, resume];

	function onupdate(purchases) {
		const purchase = productId
			? purchases?.find((item) => item.productIds?.includes(productId))
			: purchases?.[0];
		if (productId && purchases?.length && !purchase) return;
		if (!purchase) {
			onerror?.(strings.failed);
			return;
		}
		if (purchase.purchaseState === iap.PURCHASE_STATE_PURCHASED) {
			if (!purchase.isAcknowledged) {
				iap.acknowledgePurchase(
					purchase.purchaseToken,
					() => complete(purchase),
					(error) => onerror?.(error),
				);
				return;
			}
			complete(purchase);
			return;
		}

		if (purchase.purchaseState === iap.PURCHASE_STATE_PENDING) {
			alert(strings["purchase pending"], strings["purchase pending info"]);
			onerror?.(strings["purchase pending"]);
			watch(purchase, true);
			return;
		}

		helpers.error(strings.failed);
		onerror?.(strings.failed);
	}

	async function onfail(error) {
		if (error !== iap.ITEM_ALREADY_OWNED) {
			onerror?.(error);
			return;
		}
		// The store also says so while the payment is still pending.
		const isResumed = await resume().catch((reason) => {
			console.warn("Unable to look up an owned purchase", reason);
			return false;
		});
		if (!isResumed) complete();
	}

	async function resume() {
		const purchases = await helpers.promisify(iap.getPurchases);
		const purchase = purchases.find(({ productIds }) =>
			productIds.includes(productId),
		);
		if (purchase) onupdate([purchase]);
		return !!purchase;
	}

	async function complete(purchase) {
		try {
			await onpurchase(purchase);
			if (purchase) watch(purchase, false);
		} catch (error) {
			window.log("error", error);
			onerror?.(error);
		}
		// Only now, because the server reads from a plugin's order which plugin was bought.
		linkPurchases(purchase);
	}

	function watch({ purchaseToken }, pending) {
		watchPurchase({ ...product, productId, purchaseToken, pending });
	}
}
