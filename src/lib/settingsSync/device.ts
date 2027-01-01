import fsOperation from "fileSystem";
import { getThemeById } from "cm/themes";
import defaultKeyBindings from "lib/keyBindings";
import { applyChangedSettings } from "lib/reloadSettings";
import appSettings from "lib/settings";
import themes from "theme/list";
import areEqual from "utils/areEqual";
import type { SettingsDocument } from "./api";
import { getChanges, isEmpty, isPlainObject, type Values } from "./merge";
import { withoutSecrets, withSecrets } from "./secrets";

/** What is installed on this device, and the consent that was given on it. */
const DEVICE_SETTINGS = ["appIcon", "pluginsDisabled", "countDiscoverViews"];

/** Settings the account has no room for, with the values it refused. */
export type SkippedSettings = Map<string, unknown>;

/**
 * Reads what this device has to sync. Values that aren't synced from here are
 * taken from `base`, so that they count as unchanged.
 */
export async function readDevice(
	base: SettingsDocument,
	skipped: SkippedSettings,
): Promise<SettingsDocument> {
	const keyBindings = (await readKeyBindings()) ?? base.keyBindings;
	return { settings: readSettings(base.settings, skipped), keyBindings };
}

/**
 * Changes this device's settings from `local` to `target`.
 * @returns What the device has afterwards
 */
export async function applyToDevice(
	local: SettingsDocument,
	target: SettingsDocument,
	skipped: SkippedSettings,
): Promise<SettingsDocument> {
	const saving = applySettings(local.settings, target.settings, skipped);
	// Read before waiting, so that a change made in the meantime isn't missed.
	const settings = readSettings(target.settings, skipped);
	await saving;
	if (!isEmpty(getChanges(local.keyBindings, target.keyBindings)))
		await writeKeyBindings(target.keyBindings);
	return { settings, keyBindings: target.keyBindings };
}

/** Lets settings sync again whose value isn't the refused one anymore. */
export function releaseChanged(skipped: SkippedSettings): void {
	const settings = readUploadable();
	for (const [name, refused] of skipped)
		if (!areEqual(settings[name], refused)) skipped.delete(name);
}

/** Whether the user would lose own choices by taking the account's settings. */
export function hasOwnChoices(
	local: SettingsDocument,
	remote: SettingsDocument,
): boolean {
	return (
		differs(local.settings, remote.settings, getDefaultSetting) ||
		differs(local.keyBindings, remote.keyBindings, getDefaultKeyBinding)
	);
}

/**
 * Adds the defaults of settings that both sides got since `base`, such as from
 * an update of the app. Otherwise a default would look like the user's choice.
 */
export function withNewDefaults(
	base: SettingsDocument,
	local: SettingsDocument,
	remote: SettingsDocument,
): SettingsDocument {
	return {
		settings: addDefaults(
			base.settings,
			local.settings,
			remote.settings,
			getDefaultSetting,
		),
		keyBindings: addDefaults(
			base.keyBindings,
			local.keyBindings,
			remote.keyBindings,
			getDefaultKeyBinding,
		),
	};
}

function readSettings(base: Values, skipped: SkippedSettings): Values {
	const held = getHeldSettings(skipped, appSettings.value.appTheme);
	return hold(readUploadable(), base, held);
}

function readUploadable(): Values {
	return withoutSecrets(JSON.parse(JSON.stringify(appSettings.value)));
}

function getHeldSettings(skipped: SkippedSettings, appTheme: string): string[] {
	const held = [...DEVICE_SETTINGS, ...skipped.keys()];
	// The System theme picks the editor theme by this device's dark mode.
	if (appTheme === "system") held.push("editorTheme");
	return held;
}

function hold(values: Values, base: Values, keys: string[]): Values {
	const result = { ...values };
	for (const key of keys) {
		if (key in base) result[key] = base[key];
		else delete result[key];
	}
	return result;
}

async function applySettings(
	local: Values,
	target: Values,
	skipped: SkippedSettings,
): Promise<void> {
	const { appTheme, editorTheme } = appSettings.value;
	const nextAppTheme = isAvailable("appTheme", target.appTheme)
		? target.appTheme
		: appTheme;
	const held = getHeldSettings(skipped, nextAppTheme);
	// `local` doesn't have the editor theme the System theme picked.
	const isReleased = appTheme === "system" && "editorTheme" in target;
	const changes = getChanges(
		isReleased ? { ...local, editorTheme } : local,
		target,
	);
	const set: Values = {};
	const remove: string[] = [];

	for (const [key, value] of Object.entries(changes.set)) {
		if (held.includes(key) || !isAvailable(key, value)) continue;
		set[key] = withSecrets(value, appSettings.get(key));
	}
	for (const key of changes.remove) {
		if (held.includes(key)) continue;
		const secrets = withSecrets(undefined, appSettings.get(key));
		if (secrets === undefined) remove.push(key);
		else set[key] = secrets;
	}
	if (isEmpty({ set, remove })) return;

	const previousValues = await appSettings.patch({ set, remove });
	// Not awaited, because it may ask the user to reload the app.
	applyChangedSettings(previousValues).catch(console.error);
}

/** Themes from plugins may be missing on this device. */
function isAvailable(key: string, value: any): boolean {
	if (key === "appTheme") return Boolean(themes.get(String(value)));
	if (key === "editorTheme") return Boolean(getThemeById(value));
	return true;
}

/** Returns `null` while the file can't be read, such as during an edit. */
async function readKeyBindings(): Promise<Values | null> {
	try {
		const bindings = await fsOperation(KEYBINDING_FILE).readFile("json");
		return isPlainObject(bindings) ? bindings : null;
	} catch (error) {
		console.warn("Unable to read key bindings to sync:", error);
		return null;
	}
}

async function writeKeyBindings(bindings: Values): Promise<void> {
	// The watcher in main.js applies the file.
	await fsOperation(KEYBINDING_FILE).writeFile(
		JSON.stringify(bindings, undefined, 2),
		"utf8",
	);
}

function getDefaultSetting(key: string): unknown {
	return key === "lang" ? navigator.language : appSettings.getDefault(key);
}

function getDefaultKeyBinding(name: string): unknown {
	return (defaultKeyBindings as Values)[name];
}

function addDefaults(
	base: Values,
	local: Values,
	remote: Values,
	getDefault: (key: string) => unknown,
): Values {
	const result = { ...base };
	for (const key of Object.keys(local)) {
		if (key in base || !(key in remote)) continue;
		const value = getDefault(key);
		if (value !== undefined) result[key] = value;
	}
	return result;
}

function differs(
	local: Values,
	remote: Values,
	getDefault: (key: string) => unknown,
): boolean {
	return Object.entries(local).some(
		([key, value]) =>
			key in remote &&
			!areEqual(value, remote[key]) &&
			!areEqual(value, getDefault(key)),
	);
}
