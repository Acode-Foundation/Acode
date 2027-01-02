import type PageClient from "../client";
import type { DeviceEvent } from "../client";
import emit from "../emit";
import BluetoothRemoteGATTServer from "./server";

export interface DeviceInfo {
	id: string;
	name?: string;
}

export default class BluetoothDevice extends EventTarget {
	readonly id: string;
	readonly name: string | undefined;
	readonly gatt: BluetoothRemoteGATTServer;
	ongattserverdisconnected: ((event: Event) => void) | null = null;

	constructor(client: PageClient, { id, name }: DeviceInfo) {
		super();
		this.id = id;
		this.name = name;
		this.gatt = new BluetoothRemoteGATTServer(client, this);
	}

	handle({ event, characteristic, value }: DeviceEvent): void {
		if (event === "value")
			return this.gatt.receive(characteristic as number, value as string);
		this.gatt.end();
		emit(this, "gattserverdisconnected");
	}
}
