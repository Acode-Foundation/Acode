import toast from "components/toast";
import helpers from "utils/helpers";
import confirmReloadApp from "./reloadApp";
import settingEffects from "./settingEffects";
import appSettings from "./settings";

/** Applies edits made directly to settings.json to the running app. */
export default async function reloadSettings(): Promise<void> {
	let previousValues: Map<string, unknown>;
	try {
		previousValues = await appSettings.reload();
	} catch (error) {
		console.error("Failed to reload settings:", error);
		toast(helpers.errorMessage(error));
		return;
	}

	await applyChangedSettings(previousValues);
}

/** Brings the running app in line with settings that were changed elsewhere. */
export async function applyChangedSettings(
	previousValues: Map<string, unknown>,
): Promise<void> {
	for (const [setting, previous] of previousValues) {
		await applyEffect(setting, previous);
	}
	toast(strings["settings applied"]);

	if (needsAppReload(previousValues)) await confirmReloadApp();
}

async function applyEffect(setting: string, previous: unknown): Promise<void> {
	try {
		await settingEffects[setting]?.(appSettings.get(setting), previous);
	} catch (error) {
		console.error(`Failed to apply setting ${setting}:`, error);
		toast(helpers.errorMessage(error));
	}
}

function needsAppReload(changes: Map<string, unknown>): boolean {
	return (
		changes.has("pluginsDisabled") ||
		changes.has("editorRenderer") ||
		(changes.has("canvasBackend") &&
			appSettings.value.editorRenderer === "canvas")
	);
}
