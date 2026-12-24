import { fromArrayBuffer, toArrayBuffer } from "./base64";

export type NativeCallback = ((...values: any[]) => void) | null | undefined;
export type NativeExec = (
	success: NativeCallback,
	error: NativeCallback,
	service: string,
	action: string,
	args?: unknown[],
	onRelease?: () => void,
) => void;
export interface NativeReply {
	id: number;
	keep?: boolean;
	status: number;
	data?: unknown;
}
export interface NativeTransport {
	exec: NativeExec;
	/** Calls still waiting for their first reply, oldest first. */
	pendingCalls(): PendingCall[];
}
export interface PendingCall {
	name: string;
	since: number;
}
export type NativeSender = (
	service: string,
	action: string,
	args: string,
	id: number,
) => boolean | void;

/** Bind a service once, then call its actions through the shared native transport. */
export default function bridge(service: string) {
	const exec = (
		success: NativeCallback,
		error: NativeCallback,
		action: string,
		args: unknown[] = [],
		onRelease?: () => void,
	) =>
		onRelease
			? Bridge.exec(success, error, service, action, args, onRelease)
			: Bridge.exec(success, error, service, action, args);
	const call = <T = void>(action: string, args: unknown[] = []): Promise<T> =>
		new Promise((resolve, reject) => exec(resolve, reject, action, args));
	return Object.assign(call, { exec });
}

export function createTransport(send: NativeSender) {
	const callbacks = new Map<
		number,
		{ success: NativeCallback; error: NativeCallback; onRelease?: () => void }
	>();
	const unanswered = new Map<number, PendingCall>();
	let callbackId = 0;
	const exec: NativeExec = (
		success,
		error,
		service,
		action,
		args = [],
		onRelease,
	) => {
		const id = ++callbackId;
		callbacks.set(id, { success, error, onRelease });
		unanswered.set(id, { name: `${service}.${action}`, since: Date.now() });
		try {
			const encoded = args.map((value) =>
				Object.prototype.toString.call(value) === "[object ArrayBuffer]"
					? fromArrayBuffer(value as ArrayBuffer)
					: value,
			);
			if (send(service, action, JSON.stringify(encoded), id) === false)
				throw new Error(`Native service rejected ${service}.${action}`);
		} catch (exception) {
			callbacks.delete(id);
			unanswered.delete(id);
			onRelease?.();
			if (error)
				error(
					exception instanceof Error ? exception.message : String(exception),
				);
			else throw exception;
		}
	};
	const receive = ({ id, keep, status, data }: NativeReply) => {
		unanswered.delete(id);
		const callback = callbacks.get(id);
		if (!callback) return;
		if (!keep) {
			callbacks.delete(id);
			callback.onRelease?.();
		}
		if (status === 0) return;
		const listener = status === 1 ? callback.success : callback.error;
		const payload = data as { kind?: string; data?: unknown[] } | undefined;
		listener?.(
			...(payload?.kind === "multipart"
				? payload.data!.map(decode)
				: [decode(data)]),
		);
	};
	const pendingCalls = () => [...unanswered.values()];
	return { exec, receive, pendingCalls };
}

function decode(value: unknown): unknown {
	if (!value || typeof value !== "object") return value;
	const payload = value as { kind?: string; data: string };
	if (payload.kind === "binaryString") return atob(payload.data);
	if (payload.kind === "arrayBuffer") return toArrayBuffer(payload.data);
	return value;
}
