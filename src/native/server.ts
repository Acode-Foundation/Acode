import type { NativeCallback } from "./bridge";
import bridge from "./bridge";

const { exec } = bridge("Server");
const openPorts = new Set<number>();

/** Starting a server on such a port would take over the one that is there. */
export function hasServer(port: number): boolean {
	return openPorts.has(port);
}

export default (function (
	port: number,
	onRequest: NativeCallback,
	onError: NativeCallback,
) {
	openPorts.add(port);
	const onStartError: NativeCallback = (error) => {
		openPorts.delete(port);
		onError?.(error);
	};
	exec(onRequest, onStartError, "start", [port]);
	return {
		stop(onSuccess?: NativeCallback, onError?: NativeCallback) {
			onSuccess = onSuccess || function () {};
			onError = onError || console.error.bind(console);
			openPorts.delete(port);
			exec(onSuccess, onError, "stop", [port]);
		},
		send(
			req_id: string,
			data: unknown,
			onSuccess?: NativeCallback,
			onError?: NativeCallback,
		) {
			onSuccess = onSuccess || function () {};
			onError = onError || console.error.bind(console);
			exec(onSuccess, onError, "send", [port, req_id, data]);
		},
		setOnRequestHandler(onRequest: NativeCallback, onError?: NativeCallback) {
			onError = onError || console.error.bind(console);
			exec(onRequest, onError, "setOnRequestHandler", [port]);
		},
		port,
	};
});
