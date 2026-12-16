import helpers from "utils/helpers";

const storagePermissions = [
	"android.permission.READ_EXTERNAL_STORAGE",
	"android.permission.WRITE_EXTERNAL_STORAGE",
];

export default async function requestStoragePermissions(system, logger) {
	try {
		await helpers.promisify(system.requestPermissions, storagePermissions);
	} catch (error) {
		logger.log(
			"error",
			`Failed to request storage permissions: ${error.message || error}`,
		);
	}
}
