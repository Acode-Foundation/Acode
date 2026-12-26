import areEqual from "utils/areEqual";
import { vi } from "vitest";
import { loadSourceModule } from "./loadSourceModule";

export const INVALID = "Invalid settings format";

/** Starts the real settings store on the given settings file. */
export default async function loadSettings(file) {
	class ThemeBuilder {
		static fromJSON = () => new ThemeBuilder();
		toJSON = () => ({});
	}
	const { default: settings } = loadSourceModule(
		"src/lib/settings.js",
		{
			fileSystem: () => file,
			"theme/builder": ThemeBuilder,
			"theme/list": { update: vi.fn() },
			"theme/preInstalled": { getSystemEditorTheme: () => "one_dark" },
			"utils/areEqual": areEqual,
			"utils/helpers": { parseJSON },
			"utils/Url": { join: (...parts) => parts.join("/") },
			"./config": {},
			"./lang": { set: vi.fn() },
			"./systemConfiguration": { isDeviceDarkTheme: () => true },
		},
		{
			DATA_STORAGE: "file:///data",
			devicePixelRatio: 1,
			strings: { "backup invalid settings": INVALID },
			navigator: { language: "en-us" },
			system: { getGlobalSetting: (_name, resolve) => resolve(1) },
			app: { classList: { add: vi.fn(), remove: vi.fn() } },
			// Shared with the test realm so constructor checks match.
			Object,
			JSON,
			structuredClone,
		},
	);
	await settings.init();
	return settings;
}

function parseJSON(text) {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}
