import fsOperation from "fileSystem";
import { resetKeyBindings } from "cm/commandRegistry";
import quickTools from "components/quickTools";
import settingsPage from "components/settingsPage";
import loader from "dialogs/loader";
import select from "dialogs/select";
import actions from "handlers/quickTools";
import actionStack from "lib/actionStack";
import config from "lib/config";
import fileIcons from "lib/fileIcons";
import fonts from "lib/fonts";
import lang from "lib/lang";
import openFile from "lib/openFile";
import platform from "lib/platform";
import appSettings from "lib/settings";
import FontManager from "pages/fontManager";
import QuickToolsSettings from "pages/quickTools";
import encodings, { getEncoding } from "utils/encodings";
import helpers from "utils/helpers";
import { isPlayStoreInstall } from "utils/installSource";
import Url from "utils/Url";

const CURSOR_CONTROLLER_SETTINGS = [
	"cursorController",
	"cursorControllerHaptics",
];

export default function otherSettings() {
	const values = appSettings.value;
	const title = strings["app settings"].capitalize();
	const canCheckForUpdates = platform.apkUpdates && !isPlayStoreInstall();
	const appFontText = strings["app font"] || "App font";
	const appFontInfo =
		strings["settings-info-app-font-family"] ||
		"Choose the font used across the app interface.";
	const defaultFontLabel = strings.default || "Default";
	const categories = {
		interface: strings["settings-category-interface"],
		fonts: strings["settings-category-fonts"],
		filesSessions: strings["settings-category-files-sessions"],
		advanced: strings["settings-category-advanced"],
		quickTools: strings["quick tools"],
	};
	const items = [
		{
			key: "lang",
			text: strings["change language"],
			value: values.lang,
			select: lang.list,
			valueText: (value) => lang.getName(value),
			info: strings["settings-info-app-language"],
			category: categories.interface,
		},
		{
			key: "animation",
			text: strings.animation,
			value: values.animation,
			valueText: (value) => strings[value],
			select: [
				["no", strings.no],
				["yes", strings.yes],
				["system", strings.system],
			],
			info: strings["settings-info-app-animation"],
			category: categories.interface,
		},
		{
			key: "fullscreen",
			text: strings.fullscreen.capitalize(),
			checkbox: values.fullscreen,
			info: strings["settings-info-app-fullscreen"],
			category: categories.interface,
		},
		{
			key: "uiZoom",
			text: strings["ui zoom"] || "UI zoom",
			value: values.uiZoom,
			valueText: (value) => `${value}%`,
			prompt: strings["ui zoom"] || "UI zoom",
			promptType: "number",
			promptOptions: {
				test(value) {
					if (!/^\d+$/.test(String(value).trim())) return false;
					const zoom = Number(value);
					return zoom >= 70 && zoom <= 160;
				},
			},
			info:
				strings["settings-info-app-ui-zoom"] ||
				"Scale text across the Acode interface.",
			category: categories.interface,
		},
		{
			key: "keyboardMode",
			text: strings["keyboard mode"],
			value: values.keyboardMode,
			valueText(mode) {
				return strings[mode.replace(/_/g, " ").toLocaleLowerCase()];
			},
			select: [
				[appSettings.KEYBOARD_MODE_NORMAL, strings.normal],
				[appSettings.KEYBOARD_MODE_NO_SUGGESTIONS, strings["no suggestions"]],
				[
					appSettings.KEYBOARD_MODE_NO_SUGGESTIONS_AGGRESSIVE,
					strings["no suggestions aggressive"],
				],
			],
			info: strings["settings-info-app-keyboard-mode"],
			category: categories.interface,
		},
		{
			key: "vibrateOnTap",
			text: strings["vibrate on tap"],
			checkbox: values.vibrateOnTap,
			info: strings["settings-info-app-vibrate-on-tap"],
			category: categories.interface,
		},
		{
			key: "showSideButtons",
			text: strings["show side buttons"],
			checkbox: values.showSideButtons,
			info: strings["settings-info-app-side-buttons"],
			category: categories.interface,
		},
		{
			key: "showSponsorSidebarApp",
			text: `${strings.sponsor} (${strings.sidebar})`,
			checkbox: values.showSponsorSidebarApp,
			info: strings["settings-info-app-sponsor-sidebar"],
			category: categories.interface,
		},
		{
			key: "openFileListPos",
			text: strings["active files"],
			value: values.openFileListPos,
			valueText: (value) => strings[value],
			select: [
				[appSettings.OPEN_FILE_LIST_POS_SIDEBAR, strings.sidebar],
				[appSettings.OPEN_FILE_LIST_POS_HEADER, strings.header],
				[appSettings.OPEN_FILE_LIST_POS_BOTTOM, strings.bottom],
			],
			info: strings["settings-info-app-open-file-list-position"],
			category: categories.interface,
		},
		{
			key: "touchMoveThreshold",
			text: strings["touch move threshold"],
			value: values.touchMoveThreshold,
			prompt: strings["touch move threshold"],
			promptType: "number",
			promptOptions: {
				test(value) {
					return value >= 0;
				},
			},
			info: strings["settings-info-app-touch-move-threshold"],
			category: categories.interface,
		},
		{
			key: "floatingButton",
			text: strings["quick tools toggler"],
			checkbox: values.floatingButton,
			info: strings["settings-info-app-floating-button"],
			category: categories.quickTools,
		},
		{
			key: "quickTools",
			text: strings["quick tools height"],
			value: values.quickTools,
			valueText: (value) => {
				const height = Number(value) || 0;
				if (height === 0) return strings.off;
				if (height === 1) return strings.compact;
				return strings.full;
			},
			select: [
				[0, strings.off],
				[1, strings.compact],
				[2, strings.full],
			],
			info: strings["info-quickTools"],
			category: categories.quickTools,
		},
		{
			key: "quickToolsTriggerMode",
			text: strings["quicktools trigger mode"],
			value: values.quickToolsTriggerMode,
			valueText: (value) => {
				const options = {
					[appSettings.QUICKTOOLS_TRIGGER_MODE_CLICK]:
						strings["quicktools-trigger:click"],
					[appSettings.QUICKTOOLS_TRIGGER_MODE_TOUCH]:
						strings["quicktools-trigger:touch"],
				};

				return options[value] ?? (value != null ? value.capitalize() : value);
			},
			select: [
				[
					appSettings.QUICKTOOLS_TRIGGER_MODE_CLICK,
					strings["quicktools-trigger:click"],
				],
				[
					appSettings.QUICKTOOLS_TRIGGER_MODE_TOUCH,
					strings["quicktools-trigger:touch"],
				],
			],
			info: strings["settings-info-app-quick-tools-trigger-mode"],
			category: categories.quickTools,
		},
		{
			key: "cursorController",
			text: strings["cursor controller"],
			checkbox: values.cursorController,
			info: strings["settings-info-app-cursor-controller"],
			category: categories.quickTools,
		},
		{
			key: "cursorControllerHaptics",
			text: strings["cursor controller haptics"],
			checkbox: values.cursorControllerHaptics,
			info: strings["settings-info-app-cursor-controller-haptics"],
			category: categories.quickTools,
		},
		{
			key: "quickToolsSettings",
			text: strings["shortcut buttons"],
			info: strings["settings-info-app-quick-tools-settings"],
			category: categories.quickTools,
			chevron: true,
		},
		{
			key: "appFont",
			text: appFontText,
			value: values.appFont || "",
			valueText: (value) => value || defaultFontLabel,
			get select() {
				return [["", defaultFontLabel], ...fonts.getNames()];
			},
			info: appFontInfo,
			category: categories.fonts,
		},
		{
			key: "fontManager",
			text: strings["fonts"],
			info: strings["settings-info-app-font-manager"],
			category: categories.fonts,
			chevron: true,
		},
		{
			key: "iconTheme",
			text: strings["icon pack"],
			value: values.iconTheme || "builtin",
			get select() {
				return fileIcons
					.list()
					.map((theme) => [
						theme.id,
						theme.available === false
							? `${theme.name} (${strings.unavailable || "unavailable"})`
							: theme.name,
					]);
			},
			valueText: (value) => {
				const theme = fileIcons.list().find((entry) => entry.id === value);
				return theme?.name || value || "Builtin";
			},
			info: strings["settings-info-icon-pack"],
			category: categories.interface,
		},
		{
			key: "rememberFiles",
			text: strings["remember opened files"],
			checkbox: values.rememberFiles,
			info: strings["settings-info-app-remember-files"],
			category: categories.filesSessions,
		},
		{
			key: "rememberFolders",
			text: strings["remember opened folders"],
			checkbox: values.rememberFolders,
			info: strings["settings-info-app-remember-folders"],
			category: categories.filesSessions,
		},
		{
			key: "retryRemoteFsAfterFail",
			text: strings["retry ftp/sftp when fail"],
			checkbox: values.retryRemoteFsAfterFail,
			info: strings["settings-info-app-retry-remote-fs"],
			category: categories.filesSessions,
		},
		{
			key: "excludeFolders",
			text: strings["exclude files"],
			value: values.excludeFolders.join("\n"),
			prompt: strings["exclude files"],
			promptType: "textarea",
			promptOptions: {
				test(value) {
					if (!value.trim()) return true;
					return value.split("\n").every((item) => {
						return item.trim().length > 0;
					});
				},
			},
			info: strings["settings-info-app-exclude-folders"],
			category: categories.filesSessions,
		},
		{
			key: "useFileOperationExclusions",
			text:
				strings["apply exclusions when copying"] ||
				"Apply exclusions when copying",
			checkbox: values.useFileOperationExclusions,
			info:
				strings["settings-info-app-use-file-operation-exclusions"] ||
				"Skip files and folders matching the exclusion patterns during copy and paste operations.",
			category: categories.filesSessions,
		},
		{
			key: "defaultFileEncoding",
			text: strings["default file encoding"],
			value: values.defaultFileEncoding,
			valueText: (value) =>
				value === "auto" ? strings.auto || "Auto" : getEncoding(value).label,
			select: [
				["auto", strings.auto || "Auto"],
				...Object.keys(encodings).map((id) => {
					const encoding = encodings[id];
					return [id, encoding.label];
				}),
			],
			info: strings["settings-info-app-default-file-encoding"],
			category: categories.filesSessions,
		},
		{
			key: "keybindings",
			text: strings["key bindings"],
			info: strings["settings-info-app-keybindings"],
			category: categories.advanced,
			chevron: true,
		},
		{
			key: "confirmOnExit",
			text: strings["confirm on exit"],
			checkbox: values.confirmOnExit,
			info: strings["settings-info-app-confirm-on-exit"],
			category: categories.advanced,
		},
		{
			key: "checkFiles",
			text: strings["check file changes"],
			checkbox: values.checkFiles,
			info: strings["settings-info-app-check-files"],
			category: categories.advanced,
		},
		...(canCheckForUpdates
			? [
					{
						key: "checkForAppUpdates",
						text: strings["check for app updates"],
						checkbox: values.checkForAppUpdates,
						info: strings["info-checkForAppUpdates"],
						category: categories.advanced,
					},
				]
			: []),
		{
			key: "console",
			text: strings.console,
			value: values.console,
			valueText: (value) => {
				const options = {
					[appSettings.CONSOLE_LEGACY]: "Legacy",
					[appSettings.CONSOLE_ERUDA]: "Eruda",
				};
				return options[value] ?? (value != null ? value.capitalize() : value);
			},
			select: [
				[appSettings.CONSOLE_LEGACY, "Legacy"],
				[appSettings.CONSOLE_ERUDA, "Eruda"],
			],
			info: strings["settings-info-app-console"],
			category: categories.advanced,
		},
		{
			key: "developerMode",
			text: strings["developer mode"],
			checkbox: values.developerMode,
			info: strings["info-developermode"],
			category: categories.advanced,
		},
		{
			key: "cleanInstallState",
			text: strings["clean install state"],
			info: strings["settings-info-app-clean-install-state"],
			category: categories.advanced,
			chevron: true,
		},
	];

	for (const item of items) {
		if (CURSOR_CONTROLLER_SETTINGS.includes(item.key)) {
			item.disabled = !isCursorControllerSettingEnabled(item.key);
		}
	}

	const page = settingsPage(
		title,
		items.filter((item) => platform.appExit || item.key !== "confirmOnExit"),
		callback,
		undefined,
		{
			preserveOrder: true,
			pageClassName: "detail-settings-page",
			listClassName: "detail-settings-list",
			infoAsDescription: true,
			valueInTail: true,
		},
	);

	return page;

	function isCursorControllerSettingEnabled(key) {
		const { quickTools, cursorController } = appSettings.value;
		if (!Number(quickTools)) return false;
		return key !== "cursorControllerHaptics" || !!cursorController;
	}

	function updateCursorControllerSettings() {
		for (const key of CURSOR_CONTROLLER_SETTINGS) {
			page.setItemDisabled(key, !isCursorControllerSettingEnabled(key));
		}
	}

	async function callback(key, value) {
		switch (key) {
			case "keybindings": {
				value = await select(strings["key bindings"], [
					["edit", strings.edit],
					["reset", strings.reset],
				]);
				if (!value) return;

				if (value === "edit") {
					actionStack.pop(2);
					openFile(KEYBINDING_FILE);
				} else {
					resetKeyBindings();
				}
				return;
			}

			case "quickToolsSettings":
				QuickToolsSettings();
				return;

			case "fontManager":
				FontManager();
				return;

			case "appFont":
				await fonts.setAppFont(value);
				break;

			case "console": {
				if (value !== "eruda") {
					break;
				}

				const fs = fsOperation(Url.join(DATA_STORAGE, "eruda.js"));
				if (await fs.exists()) {
					break;
				}

				loader.create(
					strings["downloading file"].replace("{file}", "eruda.js"),
					strings["downloading..."],
				);
				try {
					const erudaScript = await fsOperation(config.ERUDA_CDN).readFile(
						"utf-8",
					);
					await fsOperation(DATA_STORAGE).createFile("eruda.js", erudaScript);
					loader.destroy();
				} catch (error) {
					helpers.error(error);
				}
				break;
			}

			case "developerMode": {
				if (value) {
					const devTools = (await import("lib/devTools")).default;
					try {
						await devTools.init(true);
						toast(
							strings["developer mode enabled"] ||
								"Developer mode enabled. Use command palette to toggle inspector.",
						);
					} catch (error) {
						helpers.error(error);
						value = false;
					}
				} else {
					const devTools = (await import("lib/devTools")).default;
					devTools.destroy();
					toast(
						strings["developer mode disabled"] || "Developer mode disabled",
					);
				}
				break;
			}

			case "cleanInstallState": {
				const INSTALL_STATE_STORAGE = Url.join(DATA_STORAGE, ".install-state");

				const fs = fsOperation(INSTALL_STATE_STORAGE);

				if (!(await fs.exists())) {
					toast(strings["no such file or directory"]);
					break;
				}

				loader.create("loading...");

				try {
					await fs.delete();
					loader.destroy();
					toast(strings["success"]);
				} catch (error) {
					helpers.error(error);
					loader.destroy();
				}
				break;
			}

			case "rememberFiles":
				if (!value) {
					delete localStorage.files;
				}
				break;

			case "rememberFolders":
				if (!value) {
					delete localStorage.folders;
				}
				break;

			case "floatingButton":
				if (value && !editorManager.activeFile?.hideQuickTools) {
					clearTimeout(quickTools.$toggler._hideTimeout);
					quickTools.$toggler._hideTimeout = null;
					quickTools.$toggler.classList.remove("hide");
					if (!quickTools.$toggler.isConnected) {
						root.appendOuter(quickTools.$toggler);
					}
				} else {
					clearTimeout(quickTools.$toggler._hideTimeout);
					quickTools.$toggler.classList.add("hide");
					quickTools.$toggler._hideTimeout = setTimeout(() => {
						quickTools.$toggler.remove();
						quickTools.$toggler._hideTimeout = null;
					}, 300);
				}
				break;

			case "keyboardMode":
				system.setInputType(value);
				break;

			case "uiZoom":
				value = Number(value);
				if (!Number.isInteger(value)) return;
				value = Math.min(160, Math.max(70, value));
				break;

			case "fullscreen":
				if (value) acode.exec("enable-fullscreen");
				else acode.exec("disable-fullscreen");
				break;

			case "quickTools":
				value = Number(value) || 0;
				actions("set-height", { height: value, save: false });
				break;

			case "excludeFolders":
				value = value
					.split("\n")
					.map((item) => item.trim())
					.filter((item) => item.length > 0);
				break;

			default:
				break;
		}

		await appSettings.update({
			[key]: value,
		});
		// The cursor knob sits on the Quick Tools rows, so it has nothing to show without them.
		if (key === "quickTools" || key === "cursorController") {
			updateCursorControllerSettings();
		}
	}
}
