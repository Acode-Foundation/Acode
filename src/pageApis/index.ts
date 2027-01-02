/**
 * Adds APIs to the pages that Acode opens which neither Android's WebView nor
 * iOS's has. The native side injects this script before a page's own scripts run.
 */
import addBluetooth from "./bluetooth";
import PageClient, { type NativePort } from "./client";
import addNotifications from "./notifications";
import addWifi from "./wifi";

interface InjectedGlobals {
	acodePage?: NativePort;
	/** What this phone supports, such as "wifi" */
	acodePageFeatures?: string[];
}

const ADD_FEATURE: Record<string, (client: PageClient) => void> = {
	bluetooth: addBluetooth,
	notifications: addNotifications,
	wifi: addWifi,
};

const { acodePage, acodePageFeatures = [] } = window as InjectedGlobals;

if (acodePage) {
	const client = new PageClient(acodePage);
	// Ends what the page that was here before did
	client.call("reset").catch(console.error);
	// Browsers also keep such APIs from pages that others could change on their way
	if (window.isSecureContext)
		for (const feature of acodePageFeatures) ADD_FEATURE[feature](client);
}
