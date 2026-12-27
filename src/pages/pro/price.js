import config from "lib/config";
import { PRO_PRODUCT_ID } from "lib/removeAds";
import helpers from "utils/helpers";

/**
 * @returns {Promise<string>} Localized price from whichever checkout will be used
 */
export default async function getProPrice() {
	const price = helpers.shouldAllowExternalPurchase()
		? await getWebsitePrice()
		: await getStorePrice();
	if (!price) throw new Error(strings["product not available"]);
	return price;
}

async function getStorePrice() {
	const products = await helpers.promisify(iap.getProducts, [PRO_PRODUCT_ID]);
	return products?.find(({ productId }) => productId === PRO_PRODUCT_ID)?.price;
}

async function getWebsitePrice() {
	const response = await fetch(`${config.API_BASE}/razorpay/pro-status`);
	if (!response.ok) return "";
	const { price, symbol } = await response.json();
	return price ? `${symbol}${price}` : "";
}
