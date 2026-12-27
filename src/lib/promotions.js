import config from "lib/config";
import platform from "lib/platform";

/**
 * Builds a promotions API URL. The iOS proxy sends Android's origin, so iOS
 * has to name itself for the analytics to tell them apart.
 * @param {string} [path]
 */
export default function getPromotionsURL(path = "") {
	const source = platform.isIOS ? "?source=app_acode" : "";
	return `${config.API_BASE}/promotions${path}${source}`;
}
