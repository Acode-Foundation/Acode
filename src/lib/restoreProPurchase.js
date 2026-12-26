import toast from "components/toast";
import loader from "dialogs/loader";
import helpers from "utils/helpers";
import { isProPurchase, restorePurchases } from "./removeAds";

/** Restore store purchases and tell the user what happened. */
export default async function restoreProPurchase() {
	loader.create(
		strings["restore purchases"] || "Restore purchases",
		strings["loading..."],
	);
	try {
		const purchases = await restorePurchases();
		toast(
			purchases.some(isProPurchase)
				? strings["purchases restored"] || "Purchases restored"
				: strings["no purchases to restore"] || "No purchases to restore",
		);
	} catch (error) {
		helpers.error(error);
	} finally {
		loader.destroy();
	}
}
