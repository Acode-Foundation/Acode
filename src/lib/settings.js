import fsOperation from "fileSystem";
import ThemeBuilder from "theme/builder";
import themes from "theme/list";
import { getSystemEditorTheme } from "theme/preInstalled";
import areEqual from "utils/areEqual";
import helpers from "utils/helpers";
import Url from "utils/Url";
import config from "./config";
import lang from "./lang";
import { isDeviceDarkTheme } from "./systemConfiguration";

/**
 * @typedef {object} fileBrowserSettings
 * @property {string} showHiddenFiles
 * @property {string} sortByName
 */

/**
 * @typedef {object} searchAndFindSettings
 * @property {boolean} wrap
 * @property {boolean} caseSensitive
 * @property {boolean} regExp
 */

class Settings {
	#customTheme = new ThemeBuilder("Custom").toJSON();
	#defaultSettings;
	#oldSettings;
	#initialized = false;
	#uiZoomBaseFontSize = {
		root: null,
		body: null,
	};
	#on = {
		update: [],
		"update:after": [],
		reset: [],
		reload: [],
	};
	#searchSettings = {
		caseSensitive: false,
		regExp: false,
		wholeWord: false,
	};
	#fileBrowserSettings = {
		showHiddenFiles: false,
		sortByName: true,
		listFiles: true,
	};
	#excludeFolders = [
		"**/node_modules/**",
		"**/bower_components/**",
		"**/jspm_packages/**",
		"**/.npm/**",
		"**/flow-typed/**",
		"**/vendor/**",
		"**/composer/**",
		"**/venv/**",
		"**/.virtualenv/**",
		"**/__pycache__/**",
		"**/.pytest_cache/**",
		"**/.eggs/**",
		"**/*.egg-info/**",
		"**/.git/**",
		"**/.svn/**",
		"**/.hg/**",
		"**/.vscode/**",
		"**/.idea/**",
		"**/.vs/**",
		"**/.project/**",
		"**/.settings/**",
		"**/.classpath/**",
		"**/dist/**",
		"**/build/**",
		"**/out/**",
		"**/target/**",
		"**/bin/**",
		"**/obj/**",
		"**/coverage/**",
		"**/.nyc_output/**",
		"**/htmlcov/**",
		"**/temp/**",
		"**/tmp/**",
		"**/.cache/**",
		"**/.gradle/**",
		"**/logs/**",
		"**/.sass-cache/**",
		"**/.DS_Store/**",
		"**/Thumbs.db/**",
	];

	QUICKTOOLS_ROWS = 2;
	QUICKTOOLS_GROUP_CAPACITY = 8;
	QUICKTOOLS_GROUPS = 2;
	#QUICKTOOLS_SIZE =
		this.QUICKTOOLS_GROUP_CAPACITY * // items per group
		this.QUICKTOOLS_GROUPS * // number of groups
		this.QUICKTOOLS_ROWS; // number of rows

	QUICKTOOLS_TRIGGER_MODE_TOUCH = "touch";
	QUICKTOOLS_TRIGGER_MODE_CLICK = "click";
	OPEN_FILE_LIST_POS_HEADER = "header";
	OPEN_FILE_LIST_POS_SIDEBAR = "sidebar";
	OPEN_FILE_LIST_POS_BOTTOM = "bottom";
	KEYBOARD_MODE_NO_SUGGESTIONS = "NO_SUGGESTIONS";
	KEYBOARD_MODE_NO_SUGGESTIONS_AGGRESSIVE = "NO_SUGGESTIONS_AGGRESSIVE";
	KEYBOARD_MODE_NORMAL = "NORMAL";
	CONSOLE_ERUDA = "eruda";
	CONSOLE_LEGACY = "legacy";
	PREVIEW_MODE_INAPP = "inapp";
	PREVIEW_MODE_BROWSER = "browser";

	/**@type {{[key: string]: import('components/settingsPage').SettingsPage}} */
	uiSettings = {};

	/** Whether the settings file was missing or unreadable at startup. */
	restoredDefaults = false;

	constructor() {
		this.#defaultSettings = {
			animation: "system",
			appTheme: "dark",
			autosave: 0,
			fileBrowser: this.#fileBrowserSettings,
			formatter: {},
			prettier: {},
			maxFileSize: 12,
			serverPort: config.SERVER_PORT,
			previewPort: config.PREVIEW_PORT,
			showConsoleToggler: true,
			previewMode: this.PREVIEW_MODE_INAPP,
			disableCache: false,
			useCurrentFileForPreview: false,
			host: "localhost",
			search: this.#searchSettings,
			searchInFilesOnType: true,
			lang: "en-us",
			uiZoom: 100,
			fontSize: "12px",
			cursorWidth: 2,
			editorTheme: "one_dark",
			editorRenderer: "dom",
			canvasBackend: "auto",
			canvasGutterMarkers: "shared",
			canvasMagnifier: true,
			stickyScroll: false,
			stickyScrollMaxLines: 5,
			cursorBlinkRate: 1200,
			textWrap: false,
			wrappingIndent: "same",
			softTab: true,
			tabSize: 2,
			retryRemoteFsAfterFail: true,
			linenumbers: true,
			formatOnSave: false,
			fadeFoldWidgets: false,
			autoCorrect: true,
			openFileListPos: this.OPEN_FILE_LIST_POS_HEADER,
			quickTools: 2,
			quickToolsTriggerMode: this.QUICKTOOLS_TRIGGER_MODE_TOUCH,
			cursorController: true,
			cursorControllerHaptics: true,
			appFont: "",
			editorFont: "Roboto Mono",
			vibrateOnTap: true,
			fullscreen: false,
			floatingButton: false,
			liveAutoCompletion: true,
			localWordCompletion: true,
			languageCompletion: true,
			recommendExtensions: true,
			useEmmet: true,
			autoIndent: true,
			codeFolding: true,
			autoCloseBrackets: true,
			bracketMatching: true,
			highlightActiveLine: true,
			highlightSelectionMatches: false,
			autoCloseTags: true,
			autoRenameTags: true,
			showPrintMargin: false,
			printMargin: 80,
			scrollbarSize: 20,
			scrollbarHeight: 50,
			showSpaces: false,
			confirmOnExit: true,
			lineHeight: 1.4,
			lineHeightMigrated: true,
			leftMargin: 50,
			checkFiles: true,
			checkForAppUpdates: false,
			countDiscoverViews: false,
			desktopMode: false,
			console: this.CONSOLE_LEGACY,
			keyboardMode: this.KEYBOARD_MODE_NO_SUGGESTIONS_AGGRESSIVE,
			rememberFiles: true,
			rememberFolders: true,
			diagonalScrolling: false,
			reverseScrolling: false,
			scrollSpeed: config.SCROLL_SPEED_NORMAL,
			scrollPastEnd: "medium",
			customTheme: this.#customTheme,
			savedThemes: [],
			relativeLineNumbers: false,
			elasticTabstops: false,
			rtlText: false,
			useTextareaForIME: false,
			touchMoveThreshold: Math.round((1 / devicePixelRatio) * 10) / 20,
			quicktoolsItems: [
				2, 1, 5, 3, 4, 18, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 33, 21, 20,
				16, 19, 17, 23, 24, 25, 26, 27, 28, 29, 30, 31,
			],
			excludeFolders: this.#excludeFolders,
			useFileOperationExclusions: true,
			defaultFileEncoding: "UTF-8",
			inlineAutoCompletion: true,
			colorPreview: true,
			maxRetryCount: 3,
			showRetryToast: false,
			showSideButtons: true,
			showSponsorSidebarApp: true,
			showAnnotations: false,
			lintGutter: true,
			indentGuides: false,
			rainbowBrackets: true,
			pluginsDisabled: {}, // pluginId: true/false
			lsp: {
				servers: {},
				allowNonTerminalWorkspace: false,
				runtime: {
					default: "auto",
					servers: {},
					workspaces: {},
				},
			},
			developerMode: false,
			shiftClickSelection: true,
			showShareButton: true,
			appIcon: "default",
			iconTheme: "builtin",
			showWelcomeOnStart: true,
		};
		this.value = structuredClone(this.#defaultSettings);
	}

	async init() {
		if (this.#initialized) return;
		this.settingsFile = Url.join(DATA_STORAGE, "settings.json");

		this.#defaultSettings.appTheme = "system";
		this.#defaultSettings.editorTheme = getSystemEditorTheme(
			isDeviceDarkTheme(),
		);

		this.#initialized = true;

		const fs = fsOperation(this.settingsFile);

		if (!(await fs.exists())) {
			this.restoredDefaults = true;
			await this.#save();
			this.value = structuredClone(this.#defaultSettings);
			this.#oldSettings = structuredClone(this.#defaultSettings);
			this.value.lang = navigator.language || "en-us";
			return;
		}

		const settings = helpers.parseJSON(await fs.readFile("utf8"));
		if (settings) {
			this.#normalize(settings);
			this.value = structuredClone(settings);
			this.#oldSettings = structuredClone(settings);
			try {
				themes.update(ThemeBuilder.fromJSON(this.value.customTheme));
			} catch (error) {
				themes.update(new ThemeBuilder("Custom").toJSON());
			}

			// Ensure pluginsDisabled exists
			if (!this.value.pluginsDisabled) this.value.pluginsDisabled = {};

			return;
		}

		this.restoredDefaults = true;
		await this.reset();
	}

	/**
	 * Reads the settings file again and applies what changed, without writing
	 * the file back: it may be open in the editor.
	 * @returns {Promise<Map<string, any>>} Changed settings with their previous values
	 */
	async reload() {
		const settings = parseSettings(
			await fsOperation(this.settingsFile).readFile("utf8"),
		);
		this.#normalize(settings);

		const previous = structuredClone(this.value);
		// Settings pages and plugins hold on to this object, and plugins may keep
		// values in it that were never saved, so update it in place.
		Object.assign(this.value, settings);
		this.#oldSettings = structuredClone(this.value);
		return this.#announceChanges(previous);
	}

	/**
	 * Applies and saves settings from another device. Unlike `update`, it also
	 * adds settings this version doesn't know and can remove some.
	 * @param {{set: Object, remove: string[]}} changes
	 * @returns {Promise<Map<string, any>>} Changed settings with their previous values
	 */
	async patch({ set, remove }) {
		const previous = structuredClone(this.value);
		for (const key of remove) delete this.value[key];
		for (const [key, value] of Object.entries(set)) {
			const current = this.#defaultSettings[key];
			if (current === undefined || typeof value === typeof current)
				this.value[key] = value;
		}
		this.#normalize(this.value);
		const changedSettings = this.#announceChanges(previous);
		await this.#save();
		return changedSettings;
	}

	getDefault(setting) {
		return this.#defaultSettings[setting];
	}

	#announceChanges(previous) {
		const changedSettings = this.#getChangedKeys(previous);
		for (const setting of changedSettings) {
			this.#applySettings(setting);
			this.#notify(setting);
		}
		for (const setting of changedSettings) this.#notify(setting, ":after");
		if (changedSettings.length) {
			for (const listener of this.#on.reload) listener();
		}

		return new Map(
			changedSettings.map((setting) => [setting, previous[setting]]),
		);
	}

	#normalize(settings) {
		// The old default line height (2) never reached the editor's lines
		// (CodeMirror's 1.4 won), so nobody saw it. Now that it applies,
		// keep what the editor showed instead of doubling line spacing.
		if (settings.lineHeightMigrated === undefined && settings.lineHeight === 2)
			settings.lineHeight = 1.4;

		// make sure that all the settings are present
		for (const [setting, defaultValue] of Object.entries(
			this.#defaultSettings,
		)) {
			const value = settings[setting];
			if (value == null || typeof value !== typeof defaultValue) {
				settings[setting] = structuredClone(defaultValue);
			}
		}
	}

	async #save() {
		try {
			const fs = fsOperation(this.settingsFile);
			const settingsText = JSON.stringify(this.value, undefined, 4);

			if (!(await fs.exists())) {
				const dirFs = fsOperation(DATA_STORAGE);
				await dirFs.createFile("settings.json");
			}

			await fs.writeFile(settingsText);
			this.#oldSettings = structuredClone(this.value);
		} catch (error) {
			toast(strings["settings save failed"] || "Settings save failed");
			console.error("Settings save failed:", error);
		}
	}

	/**
	 *
	 * @param {Object} [settings] - if provided, the settings will be updated
	 * @param {Boolean} [showToast] - if false, the toast will not be shown
	 * default is true
	 * @param {Boolean} [saveFile] - if false, the settings will not be saved to the file,
	 * default is true
	 */
	async update(settings, showToast = true, saveFile = true) {
		if (typeof settings === "boolean") {
			showToast = settings;
			settings = undefined;
		}

		if (settings) {
			Object.keys(settings).forEach((key) => {
				if (key in this.value) this.value[key] = settings[key];
			});
		}

		const changedSettings = this.#getChangedKeys();
		changedSettings.forEach((setting) => {
			this.#applySettings(setting);
			this.#notify(setting);
		});

		if (saveFile) await this.#save();

		changedSettings.forEach((setting) => this.#notify(setting, ":after"));
	}

	#notify(setting, phase = "") {
		const listeners = [
			...this.#on[`update${phase}`],
			...(this.#on[`update:${setting}${phase}`] ?? []),
		];
		for (const listener of listeners) listener(this.value[setting]);
	}

	async reset(setting) {
		if (setting) {
			if (setting in this.#defaultSettings) {
				this.value[setting] = structuredClone(this.#defaultSettings[setting]);
				await this.update();
			} else {
				return false;
			}
		} else {
			this.value = structuredClone(this.#defaultSettings);
			await this.update(false);
		}

		this.#on.reset.forEach((onreset) => onreset(this.value));
	}

	/**
	 * Adds a listener for the given event. `reload` is for changes that weren't
	 * made in the settings pages, such as in the settings file or by the sync.
	 * @param {`update:${string}` | 'reset' | 'reload'} event
	 * @param {function():void} callback
	 */
	on(event, callback) {
		if (!this.#on[event]) this.#on[event] = [];
		this.#on[event].push(callback);
	}

	/**
	 * Removes the given callback from the given event
	 * @param {'update' | 'reset' | 'reload'} event
	 * @param {function():void} callback
	 */
	off(event, callback) {
		const index = this.#on[event]?.indexOf(callback) ?? -1;
		if (index > -1) this.#on[event].splice(index, 1);
	}

	/**
	 * Gets a setting with the given key
	 * @param {String} key
	 * @returns
	 */
	get(key) {
		return this.value[key];
	}

	/**
	 * Returns settings that differ from the given ones
	 * @param {Object} [previous] - defaults to the last saved settings
	 * @returns {Array<String>}
	 */
	#getChangedKeys(previous = this.#oldSettings) {
		if (!previous) return [];
		const keys = new Set([
			...Object.keys(previous),
			...Object.keys(this.value),
		]);
		return [...keys].filter((key) => !areEqual(previous[key], this.value[key]));
	}

	#applySettings(setting) {
		switch (setting) {
			case "animation":
				this.applyAnimationSetting();
				break;

			case "uiZoom":
				this.applyUiZoomSetting();
				break;

			case "lang":
				this.applyLangSetting();
				break;

			default:
				break;
		}
	}

	async applyAnimationSetting() {
		let value = this.value.animation;
		if (value === "system") {
			const res = await new Promise((resolve, reject) => {
				system.getGlobalSetting("animator_duration_scale", resolve, reject);
			});
			if (res) value = "yes";
			else value = "no";
		}

		if (value === "yes") {
			app.classList.remove("no-animation");
		} else if (value === "no") {
			app.classList.add("no-animation");
		}
	}

	applyUiZoomSetting() {
		const zoom = Number(this.value.uiZoom) || 100;
		const clamped = Math.min(160, Math.max(70, zoom));
		if (clamped === 100) {
			document.documentElement.style.fontSize = "";
			document.body.style.fontSize = "";
			if (window.root) {
				window.root.style.zoom = "";
				window.root.style.width = "";
				window.root.style.height = "";
			}
			return;
		}

		const rootFontSize =
			this.#uiZoomBaseFontSize.root ||
			Number.parseFloat(getComputedStyle(document.documentElement).fontSize) ||
			14;
		const bodyFontSize =
			this.#uiZoomBaseFontSize.body ||
			Number.parseFloat(getComputedStyle(document.body).fontSize) ||
			rootFontSize;

		this.#uiZoomBaseFontSize.root = rootFontSize;
		this.#uiZoomBaseFontSize.body = bodyFontSize;
		document.documentElement.style.fontSize = `${(rootFontSize * clamped) / 100}px`;
		document.body.style.fontSize = `${(bodyFontSize * clamped) / 100}px`;
		if (window.root) {
			window.root.style.zoom = "";
			window.root.style.width = "";
			window.root.style.height = "";
		}
	}

	async applyLangSetting() {
		const value = this.value.lang;
		lang.set(value);
	}
}

function parseSettings(text) {
	const invalidFormat = strings["backup invalid settings"];
	let settings;
	try {
		settings = JSON.parse(text);
	} catch (error) {
		throw new Error(`${invalidFormat}: ${error.message}`);
	}
	if (settings?.constructor !== Object) throw new Error(invalidFormat);
	return settings;
}

export default new Settings();
