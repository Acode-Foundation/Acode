import config from "./config";
import { updatePluginDisabled, waitForInitialPluginLoad } from "./loadPlugins";
import startPurchaseWatch, { onPurchaseChange } from "./purchaseWatch";
import { enablePro, PRO_PRODUCT_ID } from "./removeAds";

const NOTICES = { failed: "payment failed", refunded: "purchase ended" };

/** Tells the user when a payment fails or is taken back, and turns off what they no longer own. */
export default function startPurchaseNotices() {
	onPurchaseChange(({ productId, name, pluginId }, state) => {
		if (state === "purchased") {
			if (productId === PRO_PRODUCT_ID && !config.HAS_PRO) enablePro();
			return;
		}
		acode.pushNotification(
			strings[NOTICES[state]],
			strings[`${NOTICES[state]} info`].replace("{name}", () => name),
			{ icon: "error", type: "error" },
		);
		if (state === "refunded" && pluginId) {
			turnOff(pluginId).catch(console.error);
		}
	});
	return startPurchaseWatch();
}

async function turnOff(pluginId) {
	await updatePluginDisabled(pluginId, true);
	await waitForInitialPluginLoad();
	acode.unmountPlugin(pluginId);
}
