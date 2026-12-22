import ensurePermission, { hasPermission } from "./ensurePermission";

const LOCAL_NETWORK_PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";
const LOCAL_NETWORK_PERMISSION_SDK = 37;

let permissionRequest = null;

/**
 * Runs a remote connection after asking for local network access. A denial does
 * not stop the connection, because internet servers work without the permission.
 * @template T
 * @param {() => Promise<T>} connect
 * @returns {Promise<T>}
 */
export default async function withLocalNetworkPermission(connect) {
	const granted = await requestLocalNetworkPermission();

	try {
		return await connect();
	} catch (error) {
		if (granted || !isTimeout(error)) throw error;
		throw new Error(strings["error-local-network"], { cause: error });
	}
}

async function requestLocalNetworkPermission() {
	if (!(window.ANDROID_SDK_INT >= LOCAL_NETWORK_PERMISSION_SDK)) return true;

	// Ask once per session, so retries do not prompt again after a denial.
	permissionRequest ??= ensurePermission(LOCAL_NETWORK_PERMISSION);
	return (await permissionRequest) || hasPermission(LOCAL_NETWORK_PERMISSION);
}

function isTimeout(error) {
	return /timed?\s?out/i.test(error?.message || String(error));
}
