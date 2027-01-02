import type PageClient from "../client";
import define from "../define";
import BluetoothDevice, { type DeviceInfo } from "./device";
import toNativeFilters, { type RequestDeviceOptions } from "./requestOptions";
import uuid from "./uuid";

/** Adds Web Bluetooth, without descriptors and filters by manufacturer or service data. */
export default function addBluetooth(client: PageClient): void {
	const devices = new Map<string, BluetoothDevice>();
	client.onEvent = (event) => devices.get(event.device)?.handle(event);
	define(window, "BluetoothUUID", uuid);
	define(navigator, "bluetooth", {
		getAvailability: () => client.call<boolean>("bluetooth.availability"),
		async requestDevice(options?: RequestDeviceOptions) {
			const filters = toNativeFilters(options);
			const info = await client.call<DeviceInfo>("bluetooth.requestDevice", {
				filters,
			});
			const device = devices.get(info.id) ?? new BluetoothDevice(client, info);
			devices.set(device.id, device);
			return device;
		},
	});
}
