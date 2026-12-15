import { isVersionGreater, parseVersion } from "utils/version";
import config from "../config";
import { verifyRelease } from "./verify.mjs";

const registry = `${config.API_BASE}/plugin`;

// A Request avoids the host's automatic account credentials for API URL strings.
export async function request(path, deadline, body) {
	const controller = new AbortController();
	const remaining = deadline - Date.now();
	if (remaining <= 0) throw new Error("Plugin request timed out");
	let timer;
	try {
		const response = fetch(
			new Request(registry + path, {
				credentials: "omit",
				cache: "no-store",
				signal: controller.signal,
				...(body && {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(body),
				}),
			}),
		).then((result) => {
			if (!result.ok) {
				const error = new Error(`Plugin request failed (${result.status})`);
				error.status = result.status;
				throw error;
			}
			return path.startsWith("/download/")
				? result.arrayBuffer()
				: result.json();
		});
		return await Promise.race([
			response,
			new Promise((resolve, reject) => {
				timer = setTimeout(() => {
					controller.abort();
					reject(new Error("Plugin request timed out"));
				}, remaining);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

export async function getPackage(
	pin,
	currentVersion,
	catalog,
	deadline,
	initial,
) {
	const checked = Array.isArray(catalog?.plugins);
	const latest = checked && catalog.plugins.find((item) => item?.id === pin.id);
	let retry = !checked;
	if (
		latest?.publisher === pin.publisher &&
		parseVersion(latest.version) &&
		Number.isInteger(latest.minVersionCode) &&
		/^[\da-f]{64}$/.test(latest.sha256) &&
		isVersionGreater(latest.version, currentVersion) &&
		latest.minVersionCode <= BuildInfo.versionCode &&
		[config.SUPPORTED_EDITOR, "all"].includes(latest.supportedEditor)
	) {
		let bytes;
		try {
			bytes = await request(`/download/${pin.id}`, deadline);
			const archive = await verifyRelease(bytes, latest, BuildInfo.versionCode);
			return { archive, checked: true };
		} catch (error) {
			// Retrying the same incompatible or invalid bytes cannot fix them.
			retry = !bytes && ![400, 403, 404, 410].includes(error.status);
			console.warn("Plugin update unavailable", pin.id, error);
		}
	}
	return { archive: initial ? await getBundle(pin) : null, checked: !retry };
}

export async function getBundle(pin) {
	const response = await fetch(`./preinstalled/${pin.id}.zip`);
	if (!response.ok) throw new Error("Missing bundled plugin");
	return verifyRelease(
		await response.arrayBuffer(),
		pin,
		BuildInfo.versionCode,
	);
}
