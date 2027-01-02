/** What the app adds to a page to reach its native side */
export interface NativePort {
	postMessage(message: string): void;
	onmessage: ((event: { data: string }) => void) | null;
}

export interface DeviceEvent {
	event: "disconnected" | "value";
	device: string;
	characteristic?: number;
	value?: string;
}

interface Reply {
	id: number;
	result?: unknown;
	error?: { name: string; message: string };
}

interface PendingCall {
	resolve: (result: unknown) => void;
	reject: (error: unknown) => void;
}

/** Calls the native side of the page APIs and receives what it reports. */
export default class PageClient {
	#port: NativePort;
	#calls = new Map<number, PendingCall>();
	#lastId = 0;
	onEvent: ((event: DeviceEvent) => void) | null = null;

	constructor(port: NativePort) {
		this.#port = port;
		port.onmessage = ({ data }) => this.#receive(JSON.parse(data));
	}

	call<T = void>(action: string, params: object = {}): Promise<T> {
		const id = ++this.#lastId;
		return new Promise<T>((resolve, reject) => {
			this.#calls.set(id, {
				resolve: resolve as PendingCall["resolve"],
				reject,
			});
			this.#port.postMessage(JSON.stringify({ ...params, id, action }));
		});
	}

	#receive(message: Reply | DeviceEvent): void {
		if ("event" in message) return this.onEvent?.(message);
		const call = this.#calls.get(message.id);
		this.#calls.delete(message.id);
		if (!message.error) return call?.resolve(message.result);
		const { name, message: reason } = message.error;
		call?.reject(new DOMException(reason, name));
	}
}
