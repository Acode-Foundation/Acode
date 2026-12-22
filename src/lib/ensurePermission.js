import helpers from "utils/helpers";

/**
 * Requests an Android runtime permission unless it is already granted.
 * @param {string} permission
 * @returns {Promise<boolean>} Whether the permission is granted
 */
export default async function ensurePermission(permission) {
	try {
		if (await hasPermission(permission)) return true;
		await helpers.promisify(system.requestPermission, permission);
		// An interrupted request is reported as granted, so check the real state.
		return await hasPermission(permission);
	} catch (error) {
		window.log(
			"error",
			`Failed to request permission ${permission}: ${error.message || error}`,
		);
		return false;
	}
}

export async function hasPermission(permission) {
	return Boolean(await helpers.promisify(system.hasPermission, permission));
}
