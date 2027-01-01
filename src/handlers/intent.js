import fsOperation from "fileSystem";
import { isOwnLinkKey } from "lib/appLauncher/link";
import auth from "lib/auth";
import { enablePro } from "lib/removeAds";
import helpers from "utils/helpers";
import openIncomingFiles from "./incomingFiles";
import handleWebLink from "./webLink";

const handlers = [];

/**
 *
 * @param {Intent} intent
 * @param {object} [options]
 * @param {boolean} [options.isLaunch] Whether this is the intent that launched the app
 */
export default async function HandleIntent(
	intent = {},
	{ isLaunch = false } = {},
) {
	const type = intent.action?.split(".").slice(-1)[0];

	if (["SEND", "SEND_MULTIPLE", "VIEW", "EDIT"].includes(type)) {
		/**@type {string} */
		const url =
			intent.fileUri ||
			intent.data ||
			intent.extras?.["android.intent.extra.STREAM"];
		if (type === "VIEW" && (await handleWebLink(url))) return;
		if (typeof url === "string" && url.startsWith("acode://")) {
			const path = url.replace("acode://", "");
			const [module, action, value, linkKey] = path.split("/");

			if (module === "auth" && action === "callback") {
				return;
			}

			let defaultPrevented = false;
			const event = new IntentEvent(module, action, value);
			for (const handler of handlers) {
				handler(event);
				if (event.defaultPrevented) defaultPrevented = true;
				if (event.propagationStopped) break;
			}

			if (defaultPrevented) return;

			if (module === "launcher" && action === "open" && value) {
				if (isLaunch && intent.isFromHistory) return;
				if (!isOwnLinkKey(linkKey)) {
					console.warn("Ignored a launcher link that Acode didn't make");
					return;
				}
				const { default: openLauncherLink } = await import("./launcherLink");
				await openLauncherLink(
					decodeURIComponent(value),
					isLaunch && !intent.deliveryId,
				);
				return;
			}

			if (module === "plugin" && action === "install") {
				const { default: Plugin } = await import("pages/plugin");

				// The rule for ids that the plugin store checks when a plugin is published.
				if (!value || !/^[a-z][a-z0-9._]{3,49}$/.test(value)) {
					return;
				}

				const installed = await fsOperation(PLUGIN_DIR, value).exists();
				Plugin({ id: value, installed, install: action === "install" });
			}

			if (module === "pro") {
				try {
					const user = await auth.getLoggedInUser(true);
					if (user.acode_pro) {
						enablePro();
						const settings = document.querySelector(
							'[data-action="list-item"][data-key="removeads"',
						);
						if (settings) {
							settings.remove();
						}
					}
				} catch (error) {}
			}

			return;
		}

		const incoming = intent.uris?.length
			? intent.uris
			: Array.isArray(url)
				? url
				: url == null
					? []
					: [url];
		if (!Array.isArray(incoming) || !incoming.length) return;
		// Android repeats the launch intent after a page reload. iOS does not, and
		// gives every delivery an id.
		await openIncomingFiles(incoming, isLaunch && !intent.deliveryId);
	}
}

HandleIntent.onError = (error) => {
	helpers.error(error);
};

export function addIntentHandler(handler) {
	handlers.push(handler);
}

export function removeIntentHandler(handler) {
	const index = handlers.indexOf(handler);
	if (index > -1) handlers.splice(index, 1);
}

class IntentEvent {
	module;
	action;
	value;

	#defaultPrevented = false;
	#propagationStopped = false;

	/**
	 * Creates an instance of IntentEvent.
	 * @param {string} module
	 * @param {string} action
	 * @param {string} value
	 */
	constructor(module, action, value) {
		this.module = module;
		this.action = action;
		this.value = value;
	}

	preventDefault() {
		this.#defaultPrevented = true;
	}

	stopPropagation() {
		this.#propagationStopped = true;
	}

	get defaultPrevented() {
		return this.#defaultPrevented;
	}

	get propagationStopped() {
		return this.#propagationStopped;
	}
}
