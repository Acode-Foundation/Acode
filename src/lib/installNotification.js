import helpers from "utils/helpers";
import notificationManager from "./notificationManager";

/**
 * Shows a live notification for an install and replaces it with the result. The
 * progress pops up only if the page doesn't show it already.
 * @param {import("./pluginInstall").default} install
 */
export default async function showInstallNotification(install) {
	const notification = notificationManager.pushNotification({
		icon: "extension",
		type: "info",
		toast: !isProgressVisible(install.id),
		title: () => install.name,
		message: () => install.message,
		loading: () => install.status === "active",
		progress: () => install.percent,
		progressText: () => install.progressText,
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

function isProgressVisible(id) {
	const selector = `[data-install-id="${CSS.escape(id)}"]`;
	return [...document.querySelectorAll(selector)].some(($el) => {
		const { width, left, right, top, bottom } = $el.getBoundingClientRect();
		return (
			width > 0 &&
			right > 0 &&
			left < innerWidth &&
			bottom > 0 &&
			top < innerHeight
		);
	});
}
