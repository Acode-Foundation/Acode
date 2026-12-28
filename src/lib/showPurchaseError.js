import billingError from "pages/sponsor/billingError";
import helpers from "utils/helpers";

/**
 * Explains why a purchase failed, unless the user canceled it or it is only
 * pending, which the purchase listener has already explained.
 * @param {unknown} error Often only a number of the store
 */
export default function showPurchaseError(error) {
	const { ITEM_UNAVAILABLE, USER_CANCELED } = globalThis.iap ?? {};
	if ([strings["purchase pending"], USER_CANCELED].includes(error)) return;
	helpers.error(
		error === ITEM_UNAVAILABLE
			? strings["no-product-info"]
			: billingError(error),
	);
}
