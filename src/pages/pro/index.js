import config from "lib/config";

let activePage = null;

/**
 * Shows what Acode Pro includes and its price before checkout.
 * @param {object} [options]
 * @param {import("theme/builder").default} [options.theme] Locked theme that led here
 * @returns {Promise<boolean>} Whether Pro is active once the page closes
 */
export default function openProPage(options) {
	if (config.HAS_PRO) return Promise.resolve(true);
	activePage ??= import("./pro")
		.then(({ default: ProPage }) => ProPage(options))
		.finally(() => {
			activePage = null;
		});
	return activePage;
}
