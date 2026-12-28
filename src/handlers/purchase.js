import alert from "dialogs/alert";
import helpers from "utils/helpers";

export default function purchaseListener(onpurchase, onerror, productId) {
	return [
		(purchases) => {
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
						(error) => {
							if (typeof onerror === "function") onerror(error);
						},
					);
					return;
				}
				complete(purchase);
				return;
			}

			if (purchase.purchaseState === iap.PURCHASE_STATE_PENDING) {
				alert(strings["purchase pending"], strings["purchase pending info"]);
				onerror?.(strings["purchase pending"]);
				return;
			}

			helpers.error(strings.failed);
			onerror?.(strings.failed);
		},
		(error) => {
			if (error === iap.ITEM_ALREADY_OWNED) {
				complete();
				return;
			}

			let message =
				error === iap.USER_CANCELED ? strings.canceled : strings.failed;

			if (typeof onerror === "function") onerror(message);
		},
	];

	async function complete(purchase) {
		try {
			await onpurchase(purchase);
		} catch (error) {
			window.log("error", error);
			onerror?.(error);
		}
	}
}
