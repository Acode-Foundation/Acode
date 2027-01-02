import type PageClient from "../client";
import type BluetoothDevice from "./device";
import findByUUID from "./findByUUID";
import BluetoothRemoteGATTService, { type ServiceInfo } from "./service";
import uuid, { type UUIDName } from "./uuid";

/** A device's connection, through which its services are reached */
export default class BluetoothRemoteGATTServer {
	readonly device: BluetoothDevice;
	#client: PageClient;
	#services: BluetoothRemoteGATTService[] | null = null;
	#connecting: Promise<this> | null = null;

	constructor(client: PageClient, device: BluetoothDevice) {
		this.#client = client;
		this.device = device;
	}

	get connected(): boolean {
		return this.#services !== null;
	}

	async connect(): Promise<this> {
		if (this.connected) return this;
		this.#connecting ??= this.#connect().finally(() => {
			this.#connecting = null;
		});
		return this.#connecting;
	}

	disconnect(): void {
		if (!this.connected && !this.#connecting) return;
		this.end();
		this.#client
			.call("bluetooth.disconnect", { device: this.device.id })
			.catch(console.error);
	}

	async getPrimaryService(name: UUIDName): Promise<BluetoothRemoteGATTService> {
		return (await this.getPrimaryServices(name))[0];
	}

	async getPrimaryServices(
		name?: UUIDName,
	): Promise<BluetoothRemoteGATTService[]> {
		if (!this.#services)
			throw new DOMException("The device isn't connected.", "NetworkError");
		return findByUUID(
			this.#services.filter((service) => service.isPrimary),
			name === undefined ? undefined : uuid.getService(name),
			"service",
		);
	}

	/** Whether a service is of this connection, as the next one numbers them anew. */
	hasService(service: BluetoothRemoteGATTService): boolean {
		return this.#services?.includes(service) ?? false;
	}

	receive(handle: number, value: string): void {
		for (const service of this.#services ?? [])
			service.findByHandle(handle)?.receive(value);
	}

	end(): void {
		this.#services = null;
	}

	async #connect(): Promise<this> {
		const services = await this.#client.call<ServiceInfo[]>(
			"bluetooth.connect",
			{
				device: this.device.id,
			},
		);
		this.#services = services.map(
			(info) => new BluetoothRemoteGATTService(this.#client, this.device, info),
		);
		return this;
	}
}
