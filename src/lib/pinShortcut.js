import toast from "components/toast";
import platform from "lib/platform";
import helpers from "utils/helpers";

/**
 * Asks the phone to put a shortcut on its home screen. On iOS it goes in the
 * menu of the Acode icon instead, the only place an app may add shortcuts to.
 * @param {FileShortcut} shortcut
 */
export default async function pinShortcut(shortcut) {
	try {
		await new Promise((resolve, reject) =>
			system.pinFileShortcut(shortcut, resolve, reject),
		);
		toast(
			platform.isIOS
				? strings["launcher:added-to-icon-menu"]
				: strings["shortcut request sent"],
		);
	} catch (error) {
		if (
			typeof error === "string" &&
			error.toLowerCase().includes("not supported")
		) {
			toast(strings["pin shortcuts not supported"]);
			return;
		}
		helpers.error(error);
	}
}
