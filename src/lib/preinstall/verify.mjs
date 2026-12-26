import { readPluginArchive } from "../pluginManifest.mjs";

// Runs both while bundling a release and before installing its code.
export async function verifyRelease(bytes, release, versionCode) {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	const hash = Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
	if (hash !== release.sha256) throw new Error("Plugin checksum mismatch");

	const { zip, plugin } = await readPluginArchive(
		bytes,
		"Invalid preinstalled plugin",
		true,
	);
	for (const entry of Object.values(zip.files)) {
		if (
			(entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name) ||
			entry.name.startsWith("/") ||
			/[?#%:\\]/.test(entry.name) ||
			entry.name.split("/").includes("..")
		) {
			throw new Error("Invalid plugin archive path");
		}
	}
	if (
		plugin.id !== release.id ||
		plugin.version !== release.version ||
		!Number.isInteger(plugin.minVersionCode) ||
		plugin.minVersionCode > versionCode ||
		plugin.price !== 0 ||
		plugin.dependencies?.length ||
		plugin.permissions?.length ||
		plugin.source
	) {
		throw new Error(`Unexpected package for ${release.id}`);
	}
	return { zip, plugin };
}
