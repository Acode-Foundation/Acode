import type PageClient from "./client";
import define from "./define";

interface WifiNetwork {
	ssid: string;
	password?: string;
}

/**
 * Adds `navigator.wifi`, which joins the network of a nearby device, for example
 * to set it up. The phone asks the user first. No browser has such an API.
 */
export default function addWifi(client: PageClient): void {
	define(navigator, "wifi", {
		async connect({ ssid, password }: WifiNetwork): Promise<void> {
			if (!ssid || typeof ssid !== "string")
				throw new TypeError("Pass the ssid of the network to join.");
			await client.call("wifi.connect", { ssid, password });
		},
		async disconnect(): Promise<void> {
			await client.call("wifi.disconnect");
		},
	});
}
