import settingsPage from "components/settingsPage";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import loader from "dialogs/loader";
import select from "dialogs/select";
import auth from "lib/auth";
import settingsSync from "lib/settingsSync";
import { getErrorMessage } from "lib/settingsSync/accountErrors";
import choosePreference from "lib/settingsSync/choosePreference";
import openProPage from "pages/pro";
import helpers from "utils/helpers";

export default function syncSettings() {
	const title = strings["settings sync"];
	const items = [
		{
			key: "enabled",
			text: strings["sync settings"],
			info: strings["settings-info-sync-enable"],
			checkbox: isEnabled(),
		},
		{
			key: "sync-now",
			text: strings["sync now"],
			info: getStatusText(),
		},
		{
			key: "versions",
			text: strings["sync versions"],
			info: strings["settings-info-sync-versions"],
			chevron: true,
		},
		{
			key: "delete",
			text: strings["sync delete"],
			info: strings["settings-info-sync-delete"],
		},
		{ note: strings["settings-info-sync-note"] },
	];

	const page = settingsPage(title, items, callback, undefined, {
		preserveOrder: true,
		pageClassName: "detail-settings-page",
		listClassName: "detail-settings-list",
		groupByDefault: true,
	});
	const $list = page.getListElement();
	const { show } = page;
	page.show = (goTo) => {
		page.onClose(settingsSync.onChange(update));
		update();
		show(goTo);
	};
	update();
	return page;

	async function callback(key, value) {
		switch (key) {
			case "enabled":
				await run(value ? enable : () => settingsSync.disable());
				update();
				break;

			case "sync-now":
				settingsSync.sync();
				break;

			case "versions":
				await run(restoreVersion);
				break;

			case "delete":
				if (await confirm(strings.warning, strings["sync delete warning"]))
					await run(() => settingsSync.erase());
				break;
		}
	}

	function update() {
		const enabled = isEnabled();
		$list.get('[data-key="enabled"] .input-checkbox').checked = enabled;
		$list.get('[data-key="sync-now"] .value').textContent = getStatusText();
		page.setItemDisabled("sync-now", !enabled);
		page.setItemDisabled("versions", !enabled);
	}
}

async function run(task) {
	loader.showTitleLoader();
	try {
		await task();
	} catch (error) {
		console.error("Settings sync failed:", error);
		alert(strings["settings sync"], getErrorMessage(error));
	} finally {
		loader.removeTitleLoader();
	}
}

async function enable() {
	let user = await auth.getLoggedInUser();
	if (!user) {
		if (!(await confirm(strings.confirm, strings["confirm-login"]))) return;
		await auth.login();
		user = await auth.getLoggedInUser();
	}
	if (!user?.acode_pro && helpers.shouldAllowExternalPurchase()) {
		loader.removeTitleLoader();
		if (!(await openProPage({ source: "settings" }))) return;
		loader.showTitleLoader();
	}
	await settingsSync.enable(() =>
		choosePreference(strings["sync choose settings"]),
	);
}

async function restoreVersion() {
	const versions = await settingsSync.versions();
	if (!versions.length) {
		alert(strings["sync versions"], strings["sync no versions"]);
		return;
	}
	const selected = await select(
		strings["sync versions"],
		versions.map(({ revision, savedAt }) => [
			String(revision),
			formatTime(savedAt),
		]),
	);
	const version = versions.find(
		({ revision }) => String(revision) === selected,
	);
	if (!version) return;

	const time = formatTime(version.savedAt);
	const message = strings["sync restore version"].replace("{time}", time);
	if (!(await confirm(strings.restore, message))) return;
	await settingsSync.restore(version.revision);
}

function isEnabled() {
	return settingsSync.status.state !== "off";
}

function getStatusText() {
	const { state, error, syncedAt, skipped } = settingsSync.status;
	if (state === "off") return strings["sync off"];
	if (state === "syncing") return strings["sync in progress"];
	if (state === "failed") return error;
	if (state === "waiting") return strings["sync waiting"];

	const status = strings["sync last time"].replace(
		"{time}",
		formatTime(syncedAt),
	);
	if (!skipped.length) return status;
	const names = skipped.join(", ");
	return `${status}\n${strings["sync skipped"].replace("{settings}", names)}`;
}

function formatTime(time) {
	return new Date(time).toLocaleString();
}
