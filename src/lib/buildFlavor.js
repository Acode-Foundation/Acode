import { isPlayStoreInstall } from "utils/installSource";
import config from "./config";
import platform from "./platform";

export const BUILD_FLAVOR_HEADER = "X-Build-Flavor";

/** @returns {"ios" | "fdroid" | "play" | "non-play"} */
export default function getBuildFlavor() {
	if (platform.isIOS) return "ios";
	if (__FDROID__) return "fdroid";
	return isPlayStoreInstall() ? "play" : "non-play";
}

/**
 * Other Acode subdomains are separate services, and a server that does not
 * allow the header through CORS would reject the whole request.
 * @param {URL} url
 */
export function acceptsBuildFlavor(url) {
	return url.origin === config.BASE_URL;
}
