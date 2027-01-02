import type PageClient from "../client";
import emit from "../emit";
import type BluetoothRemoteGATTService from "./service";

/** In the order of their bits in a characteristic's properties */
const PROPERTIES = [
	"broadcast",
	"read",
	"writeWithoutResponse",
	"write",
	"notify",
	"indicate",
	"authenticatedSignedWrites",
] as const;

/** The longest value that the Bluetooth specification allows */
const MAX_LENGTH = 512;

export interface CharacteristicInfo {
	uuid: string;
	/** Names the characteristic in native calls, as a UUID can occur twice */
	handle: number;
	properties: number;
}

export default class BluetoothRemoteGATTCharacteristic extends EventTarget {
	readonly service: BluetoothRemoteGATTService;
	readonly uuid: string;
	readonly handle: number;
	readonly properties: Readonly<Record<(typeof PROPERTIES)[number], boolean>>;
	value: DataView | null = null;
	oncharacteristicvaluechanged: ((event: Event) => void) | null = null;
	#client: PageClient;

	constructor(
		client: PageClient,
		service: BluetoothRemoteGATTService,
		info: CharacteristicInfo,
	) {
		super();
		this.#client = client;
		this.service = service;
		this.uuid = info.uuid;
		this.handle = info.handle;
		this.properties = Object.freeze(
			Object.fromEntries(
				PROPERTIES.map((name, bit) => [
					name,
					Boolean(info.properties & (1 << bit)),
				]),
			),
		) as BluetoothRemoteGATTCharacteristic["properties"];
	}

	async readValue(): Promise<DataView> {
		return this.receive(await this.#call<string>("read"));
	}

	/** Waits for the device's answer if it gives one. */
	writeValue(value: BufferSource): Promise<void> {
		return this.#write(value, this.properties.write);
	}

	writeValueWithResponse(value: BufferSource): Promise<void> {
		return this.#write(value, true);
	}

	writeValueWithoutResponse(value: BufferSource): Promise<void> {
		return this.#write(value, false);
	}

	async startNotifications(): Promise<this> {
		await this.#call("notify", { enabled: true });
		return this;
	}

	async stopNotifications(): Promise<this> {
		await this.#call("notify", { enabled: false });
		return this;
	}

	/** Keeps a value that the device sent, as Base64, and tells the page. */
	receive(data: string): DataView {
		const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
		const value = new DataView(bytes.buffer);
		this.value = value;
		emit(this, "characteristicvaluechanged");
		return value;
	}

	async #write(value: BufferSource, withResponse: boolean): Promise<void> {
		const bytes = toBytes(value);
		if (bytes.length > MAX_LENGTH)
			throw new DOMException(
				`A value can't be longer than ${MAX_LENGTH} bytes.`,
				"InvalidModificationError",
			);
		const data = btoa(String.fromCharCode(...bytes));
		await this.#call("write", { value: data, withResponse });
	}

	#call<T = void>(action: string, params: object = {}): Promise<T> {
		const { device } = this.service;
		if (!device.gatt.connected)
			return Promise.reject(
				new DOMException("The device isn't connected.", "NetworkError"),
			);
		if (!device.gatt.hasService(this.service))
			return Promise.reject(
				new DOMException(
					"The device has reconnected, so get the characteristic again.",
					"InvalidStateError",
				),
			);
		return this.#client.call<T>(`bluetooth.${action}`, {
			...params,
			device: device.id,
			characteristic: this.handle,
		});
	}
}

function toBytes(value: BufferSource): Uint8Array {
	if (ArrayBuffer.isView(value))
		return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
	return new Uint8Array(value);
}
