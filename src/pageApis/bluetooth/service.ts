import type PageClient from "../client";
import BluetoothRemoteGATTCharacteristic, {
	type CharacteristicInfo,
} from "./characteristic";
import type BluetoothDevice from "./device";
import findByUUID from "./findByUUID";
import uuid, { type UUIDName } from "./uuid";

export interface ServiceInfo {
	uuid: string;
	isPrimary: boolean;
	characteristics: CharacteristicInfo[];
}

export default class BluetoothRemoteGATTService extends EventTarget {
	readonly device: BluetoothDevice;
	readonly uuid: string;
	readonly isPrimary: boolean;
	#characteristics: BluetoothRemoteGATTCharacteristic[];

	constructor(client: PageClient, device: BluetoothDevice, info: ServiceInfo) {
		super();
		this.device = device;
		this.uuid = info.uuid;
		this.isPrimary = info.isPrimary;
		this.#characteristics = info.characteristics.map(
			(item) => new BluetoothRemoteGATTCharacteristic(client, this, item),
		);
	}

	async getCharacteristic(
		name: UUIDName,
	): Promise<BluetoothRemoteGATTCharacteristic> {
		return (await this.getCharacteristics(name))[0];
	}

	async getCharacteristics(
		name?: UUIDName,
	): Promise<BluetoothRemoteGATTCharacteristic[]> {
		return findByUUID(
			this.#characteristics,
			name === undefined ? undefined : uuid.getCharacteristic(name),
			"characteristic",
		);
	}

	findByHandle(handle: number): BluetoothRemoteGATTCharacteristic | undefined {
		return this.#characteristics.find((item) => item.handle === handle);
	}
}
