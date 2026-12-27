import helpers from "utils/helpers";
import notificationManager from "./notificationManager";

/**
 * Shows a live notification for an install and replaces it with the result.
 * @param {import("./pluginInstall").default} install
 */
export default async function showInstallNotification(install) {
	const notification = notificationManager.pushNotification({
		icon: "extension",
		type: "info",
		title: () => install.name,
		message: () => install.message,
		loading: () => install.status === "active",
		progress: () => install.percent,
		actions: [
			{
				text: strings.cancel,
				visible: () => install.canCancel,
				action: () => install.cancel(),
			},
		],
	});

	let result = { type: "success", message: strings.installed };
	try {
		await install.finished;
	} catch (error) {
		const message = helpers.errorMessage(error);
		result = {
			type: "error",
			message: helpers.friendlyErrorMessage(message) || message,
		};
	}

	notificationManager.closeNotification(notification);
	if (install.status === "cancelled") return;
	notificationManager.pushNotification({
		icon: "extension",
		title: install.name,
		...result,
	});
}
