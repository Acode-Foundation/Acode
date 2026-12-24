import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("utils/helpers", () => ({
	default: {
		promisify: (fn, ...args) =>
			new Promise((resolve, reject) => fn(...args, resolve, reject)),
	},
}));

const permission = "android.permission.ACCESS_LOCAL_NETWORK";
const localNetworkMessage = "Allow Nearby devices";
const timeoutError =
	"Failed to connect SFTP profile: java.net.SocketTimeoutException";

let withLocalNetworkPermission;

beforeEach(async () => {
	vi.resetModules();
	vi.stubGlobal("strings", { "error-local-network": localNetworkMessage });
	({ default: withLocalNetworkPermission } = await import(
		"lib/withLocalNetworkPermission"
	));
});

afterEach(() => vi.unstubAllGlobals());

it.each([
	0, 36,
])("connects without asking when the Android SDK is %i", async (sdk) => {
	const { requestPermission } = stubAndroid({ sdk });

	await expect(withLocalNetworkPermission(async () => "home")).resolves.toBe(
		"home",
	);
	expect(requestPermission).not.toHaveBeenCalled();
});

it("asks before connecting on Android 17", async () => {
	const { requestPermission } = stubAndroid({ allow: true });
	const connect = vi.fn(async () => {
		expect(requestPermission).toHaveBeenCalledOnce();
		return "home";
	});

	await expect(withLocalNetworkPermission(connect)).resolves.toBe("home");
	expect(requestPermission.mock.calls[0][0]).toBe(permission);
});

it("shares one prompt between concurrent connections", async () => {
	const { requestPermission } = stubAndroid({ allow: true });

	await Promise.all([
		withLocalNetworkPermission(async () => {}),
		withLocalNetworkPermission(async () => {}),
	]);
	expect(requestPermission).toHaveBeenCalledOnce();
});

it("still connects to internet servers after a denial", async () => {
	stubAndroid({ allow: false });

	await expect(withLocalNetworkPermission(async () => "home")).resolves.toBe(
		"home",
	);
});

it.each([
	timeoutError,
	"failed to connect to /192.168.0.25 (port 21): connect failed: ETIMEDOUT (Connection timed out)",
])("explains a timeout after a denial: %s", async (message) => {
	stubAndroid({ allow: false });

	await expect(
		withLocalNetworkPermission(() => Promise.reject(message)),
	).rejects.toMatchObject({ message: localNetworkMessage, cause: message });
});

it("keeps other errors after a denial", async () => {
	stubAndroid({ allow: false });
	const error = { code: "hostKeyRejected", nonRetryable: true };

	await expect(
		withLocalNetworkPermission(() => Promise.reject(error)),
	).rejects.toBe(error);
});

it("keeps the timeout error when the permission is granted", async () => {
	stubAndroid({ allow: true });

	await expect(
		withLocalNetworkPermission(() => Promise.reject(timeoutError)),
	).rejects.toBe(timeoutError);
});

it("notices a grant made in Android settings without asking again", async () => {
	const { requestPermission, grant } = stubAndroid({ allow: false });
	await withLocalNetworkPermission(async () => {});
	grant();

	await expect(
		withLocalNetworkPermission(() => Promise.reject(timeoutError)),
	).rejects.toBe(timeoutError);
	expect(requestPermission).toHaveBeenCalledOnce();
});

function stubAndroid({ sdk = 37, allow = false }) {
	let granted = false;
	const requestPermission = vi.fn((name, resolve) => {
		granted = allow;
		resolve(Number(allow));
	});

	vi.stubGlobal("window", { ANDROID_SDK_INT: sdk, log: vi.fn() });
	vi.stubGlobal("system", {
		hasPermission: (name, resolve) => resolve(Number(granted)),
		requestPermission,
	});

	return {
		requestPermission,
		grant() {
			granted = true;
		},
	};
}
