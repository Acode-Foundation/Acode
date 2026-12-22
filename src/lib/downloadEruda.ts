import fsOperation from "fileSystem";
import loader from "dialogs/loader";
import Url from "utils/Url";
import config from "./config";

/** Downloads the Eruda console once; later calls find the stored copy. */
export default async function downloadEruda(showLoader = true): Promise<void> {
	if (await fsOperation(Url.join(DATA_STORAGE, "eruda.js")).exists()) return;

	if (showLoader) {
		loader.create(
			strings["downloading file"].replace("{file}", "eruda.js"),
			strings["downloading..."],
		);
	}
	try {
		const script = await fsOperation(config.ERUDA_CDN).readFile("utf-8");
		await fsOperation(DATA_STORAGE).createFile("eruda.js", script);
	} finally {
		if (showLoader) loader.destroy();
	}
}
