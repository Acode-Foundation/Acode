import config from "lib/config";
import proEvents from "lib/proEvents";
import proPrompt from "lib/proPrompt";

let activePage = null;

/**
 * Shows what Acode Pro includes and its price before checkout.
 * @param {object} [options]
 * @param {import("theme/builder").default} [options.theme] Locked theme that led here
 * @param {import("lib/proEvents").ProSource} [options.source] What led here
 * @returns {Promise<boolean>} Whether Pro is active once the page closes
 */
export default function openProPage({ source = "other", ...options } = {}) {
	if (config.HAS_PRO) return Promise.resolve(true);
	activePage ??= import("./pro")
		.then(({ default: ProPage }) => {
			proPrompt.recordView();
			proEvents.recordView(source);
			return ProPage(options);
		})
		.finally(() => {
			activePage = null;
		});
	return activePage;
}
