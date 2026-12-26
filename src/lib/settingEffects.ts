import { applyBackgroundSessions } from "components/terminal/backgroundSessions";
import { DEFAULT_TERMINAL_SETTINGS } from "components/terminal/terminalDefaults";
import { updateActiveTerminals } from "settings/terminalSettings";
import ThemeBuilder from "theme/builder";
import themes from "theme/list";
import actions from "../handlers/quickTools";
import { applyFloatingButton } from "./applySettings";
import downloadEruda from "./downloadEruda";
import fonts from "./fonts";
import platform from "./platform";
import appSettings from "./settings";

type SettingEffect = (value: any, previous?: any) => void | Promise<void>;

/** Work a changed setting needs beyond its `update:<setting>` listeners. */
const settingEffects: Record<string, SettingEffect> = {
	appFont: (name) => fonts.setAppFont(name),
	editorFont: (name) => fonts.setEditorFont(name),
	floatingButton: applyFloatingButton,
	keyboardMode: (mode) => window.system.setInputType(mode),
	appTheme: () => themes.refresh(),
	customTheme(theme) {
		themes.update(ThemeBuilder.fromJSON(theme));
		themes.refresh();
	},
	async console(type) {
		if (type === appSettings.CONSOLE_ERUDA) await downloadEruda();
	},
	fullscreen(enabled) {
		acode.exec(enabled ? "enable-fullscreen" : "disable-fullscreen");
	},
	quickTools(height) {
		actions("set-height", { height, save: false });
	},
	rememberFiles(enabled) {
		if (!enabled) delete localStorage.files;
	},
	rememberFolders(enabled) {
		if (!enabled) delete localStorage.folders;
	},
	async developerMode(enabled) {
		const { default: devTools } = await import("lib/devTools");
		if (enabled) await devTools.init(true);
		else devTools.destroy();
	},
	terminalSettings(settings, previous) {
		const previousValues = { ...DEFAULT_TERMINAL_SETTINGS, ...previous };
		for (const [key, value] of Object.entries<any>({
			...DEFAULT_TERMINAL_SETTINGS,
			...settings,
		})) {
			if (value === previousValues[key]) continue;
			if (key === "prootDebug") setProotDebug(value);
			else if (key === "backgroundSessions") applyBackgroundSessions(value);
			else updateActiveTerminals(key, value);
		}
	},
};

export default settingEffects;

function setProotDebug(enabled: boolean): void {
	if (!platform.localExecution || !Executor) return;
	Executor.setProotDebug(enabled);
	Executor.BackgroundExecutor.setProotDebug(enabled);
}
