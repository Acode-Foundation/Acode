/** The same in both stores. */
const PRO_PRODUCT_ID = "acode_pro_new";
/** Sold on Google Play before v1.7.0. Its owners keep Pro. */
const ORIGINAL_PRO_PRODUCT_ID = "acode_pro";

export default PRO_PRODUCT_ID;

/** @param {string} productId */
export function isProProduct(productId) {
	return productId === PRO_PRODUCT_ID || productId === ORIGINAL_PRO_PRODUCT_ID;
}
