import {
	createTransport,
	type NativeReply,
	type NativeTransport,
} from "../../native/bridge";

export interface AndroidHost {
	exec(
		token: string,
		service: string,
		action: string,
		args: string,
		id: number,
	): boolean | void;
	callback(reply: NativeReply): void;
	hasMemoryFor(bytes: number): boolean;
	hasDeviceMemoryFor(bytes: number): boolean;
}

const LARGE_CALL_LENGTH = 8_000_000;
/** The WebView copies the arguments once and parsing them needs two more. */
const CALL_COPIES = 3;

export default function setup(): NativeTransport {
	const token = getPageToken();
	const transport = createTransport((service, action, args, id) => {
		if (!hasMemoryForCall(args)) {
			throw new Error(`OutOfMemoryError: ${service}.${action} is too large`);
		}
		return window.Android.exec(token, service, action, args, id);
	});
	window.Android.callback = transport.receive;
	return transport;
}

function getPageToken() {
	return (
		document.querySelector<HTMLMetaElement>('meta[name="bridge-token"]')
			?.content ?? ""
	);
}

function hasMemoryForCall(args: string) {
	if (args.length < LARGE_CALL_LENGTH) return true;
	const bytesPerCharacter = /[^\0-\xff]/.test(args) ? 2 : 1;
	return window.Android.hasMemoryFor(
		args.length * bytesPerCharacter * CALL_COPIES,
	);
}
