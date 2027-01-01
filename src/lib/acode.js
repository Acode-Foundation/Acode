import fsOperation from "fileSystem";
import sidebarApps from "sidebarApps";
import * as cmAutocomplete from "@codemirror/autocomplete";
import * as cmCommands from "@codemirror/commands";
import * as cmLanguage from "@codemirror/language";
import * as cmLint from "@codemirror/lint";
import * as cmSearch from "@codemirror/search";
import * as cmState from "@codemirror/state";
import * as cmView from "@codemirror/view";
import * as lezerCommon from "@lezer/common";
import * as lezerHighlight from "@lezer/highlight";
import * as lezerLR from "@lezer/lr";
import {
	getRegisteredCommands as listRegisteredCommands,
	refreshCommandKeymap,
	registerExternalCommand,
	removeExternalCommand,
	executeCommand as runCommand,
} from "cm/commandRegistry";
import { default as lspApi } from "cm/lsp/api";
import { getLoadedLspClient, setLspOptions } from "cm/lsp/clientLoader";
import { registerLspFormatter } from "cm/lsp/formatter";
import {
	addMode,
	getFormatAsMode,
	getModeForPath,
	getModes,
	getModesByName,
	removeMode,
} from "cm/modelist";
import cmThemeRegistry from "cm/themes";
import Contextmenu from "components/contextmenu";
import inputhints from "components/inputhints";
import Page from "components/page";
import palette from "components/palette";
import settingsPage from "components/settingsPage";
import SideButton from "components/sideButton";
import {
	getLoadedTerminalManager,
	loadTerminalManager,
} from "components/terminal/loader";
import TerminalThemeManager from "components/terminal/terminalThemeManager";
import TerminalTouchSelection from "components/terminal/terminalTouchSelection";
import toast from "components/toast";
import tutorial from "components/tutorial";
import alert from "dialogs/alert";
import colorPicker from "dialogs/color";
import confirm from "dialogs/confirm";
import dialog from "dialogs/dialog";
import loader from "dialogs/loader";
import multiPrompt from "dialogs/multiPrompt";
import prompt from "dialogs/prompt";
import select from "dialogs/select";
import { addIntentHandler, removeIntentHandler } from "handlers/intent";
import keyboardHandler from "handlers/keyboard";
import windowResize from "handlers/windowResize";
import actionStack from "lib/actionStack";
import appLauncher from "lib/appLauncher";
import background from "lib/background";
import commands from "lib/commands";
import EditorFile from "lib/editorFile";
import fileIcons from "lib/fileIcons";
import fileIndex from "lib/fileIndex";
import files from "lib/fileList";
import fileTypeHandler from "lib/fileTypeHandler";
import fonts from "lib/fonts";
import fullscreen from "lib/fullscreen";
import isPluginInstalled from "lib/isPluginInstalled";
import {
	BROKEN_PLUGINS,
	findCallingPlugin,
	LOADED_PLUGINS,
	onPluginLoadCallback,
	onPluginsLoadCompleteCallback,
} from "lib/loadPlugins";
import notificationManager from "lib/notificationManager";
import openFolder, { addedFolder } from "lib/openFolder";
import orientation from "lib/orientation";
import projects from "lib/projects";
import selectionMenu from "lib/selectionMenu";
import appSettings from "lib/settings";
import FileBrowser from "pages/fileBrowser";
import ThemeBuilder from "theme/builder";
import themes from "theme/list";
import {
	applyHighlightStyles,
	clearHighlightCache,
	getHighlightStyleSheet,
	getHighlightStyles,
	HIGHLIGHT_CLASS,
	highlightCodeBlock,
	highlightLine,
} from "utils/codeHighlight";
import Color from "utils/color";
import encodings, { decode, encode } from "utils/encodings";
import helpers from "utils/helpers";
import KeyboardEvent from "utils/keyboardEvent";
import toCssUrl from "utils/toCssUrl";
import Url from "utils/Url";
import config from "./config";
import quickToolsAdapters from "./quickToolsAdapter";
import webview from "./webview";

class Acode {
	#modules = {};
	#pluginsInit = {};
	#pluginUnmount = {};
	// Registered formatter implementations (populated by plugins)
	#formatter = [];
	#pluginWatchers = {};

	/**
	 * Clear a plugin's broken mark (so it can be retried)
	 * @param {string} pluginId
	 */
	clearBrokenPluginMark(pluginId) {
		try {
			if (BROKEN_PLUGINS.has(pluginId)) {
				BROKEN_PLUGINS.delete(pluginId);
			}
		} catch (e) {
			console.warn("Failed to clear broken plugin mark:", e);
		}
	}

	constructor() {
		const encodingsModule = {
			get encodings() {
				return encodings;
			},
			encode,
			decode,
		};

		const themesModule = {
			add: themes.add,
			get: themes.get,
			list: themes.list,
			update: themes.update,
			// Deprecated, not supported anymore
			apply: () => {},
		};

		// CodeMirror editor theme API for plugins
		const normalizeThemeSpec = (spec) => {
			if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
				console.warn(
					"[editorThemes] register(spec) expects an object: { id, caption?, dark?, getExtension|extensions|extension|theme, config? }",
				);
				return null;
			}

			const id = spec.id || spec.name;
			if (!id) {
				console.warn("[editorThemes] register(spec) requires a valid `id`.");
				return null;
			}

			const extensionSource =
				spec.getExtension || spec.extensions || spec.extension || spec.theme;
			if (extensionSource === undefined || extensionSource === null) {
				console.warn(
					`[editorThemes] register('${id}') requires extensions via getExtension/extensions/extension/theme.`,
				);
				return null;
			}

			return {
				id,
				caption: spec.caption || spec.label || id,
				isDark: spec.isDark ?? spec.dark ?? false,
				getExtension:
					typeof extensionSource === "function"
						? extensionSource
						: () => extensionSource,
				config: spec.config ?? null,
			};
		};

		const createHighlightStyle = (spec) => {
			if (!spec) return null;
			if (Array.isArray(spec)) return cmLanguage.HighlightStyle.define(spec);
			return spec;
		};

		const createTheme = ({
			styles,
			dark = false,
			highlightStyle,
			extensions = [],
		} = {}) => {
			const ext = [];

			if (styles && typeof styles === "object") {
				ext.push(cmView.EditorView.theme(styles, { dark: !!dark }));
			}

			const resolvedHighlight = createHighlightStyle(highlightStyle);
			if (resolvedHighlight) {
				ext.push(cmLanguage.syntaxHighlighting(resolvedHighlight));
			}

			if (Array.isArray(extensions)) {
				ext.push(...extensions);
			} else if (extensions) {
				ext.push(extensions);
			}

			return ext;
		};

		const editorThemesModule = {
			/**
			 * Register a CodeMirror theme from plugin code.
			 * @param {{
			 *   id: string,
			 *   caption?: string,
			 *   dark?: boolean,
			 *   getExtension?: Function,
			 *   extensions?: unknown,
			 *   config?: object
			 * }} spec
			 * `isDark`, `extension`, and `theme` are accepted aliases for compatibility.
			 * @returns {boolean}
			 */
			register: (spec) => {
				const resolved = normalizeThemeSpec(spec);
				if (!resolved) return false;
				return cmThemeRegistry.addTheme(
					resolved.id,
					resolved.caption,
					resolved.isDark,
					resolved.getExtension,
					resolved.config,
				);
			},
			unregister: (id) => cmThemeRegistry.removeTheme(id),
			list: () => cmThemeRegistry.getThemes(),
			apply: (id) => editorManager?.editor?.setTheme?.(id),
			get: (id) => cmThemeRegistry.getThemeById(id),
			getConfig: (id) => cmThemeRegistry.getThemeConfig(id),
			createTheme,
			createHighlightStyle,
			cm: {
				EditorView: cmView.EditorView,
				HighlightStyle: cmLanguage.HighlightStyle,
				syntaxHighlighting: cmLanguage.syntaxHighlighting,
				tags: lezerHighlight.tags,
			},
		};

		const sidebarAppsModule = {
			add: sidebarApps.add,
			get: sidebarApps.get,
			remove: sidebarApps.remove,
		};

		const appLauncherModule = {
			add: (launcherApp) => appLauncher.add(launcherApp, findCallingPlugin()),
			remove: appLauncher.remove,
		};

		const lspModule = {
			...lspApi,
			clientManager: {
				setOptions: (options) => setLspOptions(options),
				// No client can be active before the client module has loaded.
				getActiveClients: () =>
					getLoadedLspClient()?.clientManager.getActiveClients() ?? [],
			},
		};

		const getModeByName = (name) => {
			const normalized = String(name || "")
				.trim()
				.toLowerCase();
			if (!normalized) return null;
			return getModesByName()[normalized] || null;
		};

		const listModes = () => [...getModes()];
		const listModesByName = () => ({ ...getModesByName() });

		const aceModes = {
			addMode,
			removeMode,
			getModeForPath: (path) => getModeForPath(String(path || "")),
			getModes: () => listModes(),
			getModesByName: () => listModesByName(),
			getMode: (name) => getModeByName(name),
		};

		// Preferred CodeMirror language registration API for plugins
		const editorLanguages = {
			// name: string, extensions: string|Array<string>, caption?: string,
			// loader?: () => Extension | Promise<Extension>,
			// options?: { aliases?, filenameMatchers?, formatAs? }
			register: (name, extensions, caption, loader, options) =>
				addMode(name, extensions, caption, loader, options),
			unregister: (name) => removeMode(name),
			add: (name, extensions, caption, loader) =>
				addMode(name, extensions, caption, loader),
			remove: (name) => removeMode(name),
			list: () => listModes(),
			listByName: () => listModesByName(),
			get: (name) => getModeByName(name),
			getForPath: (path) => getModeForPath(String(path || "")),
		};

		const intent = {
			addHandler: addIntentHandler,
			removeHandler: removeIntentHandler,
		};

		const terminalTouchSelectionMoreOptions = {
			add: (option) => TerminalTouchSelection.addMoreOption(option),
			remove: (id) => TerminalTouchSelection.removeMoreOption(id),
			list: () => TerminalTouchSelection.getMoreOptions(),
		};

		const terminalModule = {
			create: async (options) =>
				(await loadTerminalManager()).createTerminal(options),
			createLocal: async (options) =>
				(await loadTerminalManager()).createLocalTerminal(options),
			createServer: async (options) =>
				(await loadTerminalManager()).createServerTerminal(options),
			// No terminal can exist before the manager has loaded.
			get: (id) => getLoadedTerminalManager()?.getTerminal(id) ?? null,
			getAll: () => getLoadedTerminalManager()?.getAllTerminals() ?? new Map(),
			write: (id, data) => this.#secureTerminalWrite(id, data),
			clear: (id) => getLoadedTerminalManager()?.clearTerminal(id),
			close: async (id) => (await loadTerminalManager()).closeTerminal(id),
			moreOptions: terminalTouchSelectionMoreOptions,
			touchSelection: {
				moreOptions: terminalTouchSelectionMoreOptions,
			},
			themes: {
				register: (name, theme, pluginId) =>
					TerminalThemeManager.registerTheme(name, theme, pluginId),
				unregister: (name, pluginId) =>
					TerminalThemeManager.unregisterTheme(name, pluginId),
				get: (name) => TerminalThemeManager.getTheme(name),
				getAll: () => TerminalThemeManager.getAllThemes(),
				getNames: () => TerminalThemeManager.getThemeNames(),
				createVariant: (baseName, overrides) =>
					TerminalThemeManager.createVariant(baseName, overrides),
			},
		};

		const codeHighlightModule = Object.freeze({
			highlightLine,
			highlightCodeBlock,
			highlight: highlightCodeBlock,
			clearCache: clearHighlightCache,
			applyStyles: applyHighlightStyles,
			getStyles: getHighlightStyles,
			getStyleSheet: getHighlightStyleSheet,
			HIGHLIGHT_CLASS,
		});

		const codemirrorModule = Object.freeze({
			autocomplete: cmAutocomplete,
			commands: cmCommands,
			language: cmLanguage,
			lezer: Object.freeze({
				...lezerHighlight,
				common: lezerCommon,
				highlight: lezerHighlight,
				lr: lezerLR,
			}),
			lint: cmLint,
			search: cmSearch,
			state: cmState,
			view: cmView,
			highlight: codeHighlightModule,
		});

		const configProxy = new Proxy(config, {
			set(target, prop, value, receiver) {
				console.warn(
					`[Security Alert] Attempt to modify read-only config property '${String(prop)}' blocked.`,
				);
				return true;
			},
			defineProperty(target, prop, descriptor) {
				console.warn(
					`[Security Alert] Attempt to define property '${String(prop)}' on read-only config blocked.`,
				);
				return true;
			},
			deleteProperty(target, prop) {
				console.warn(
					`[Security Alert] Attempt to delete property '${String(prop)}' on read-only config blocked.`,
				);
				return true;
			},
			setPrototypeOf(target, prototype) {
				console.warn(
					`[Security Alert] Attempt to change prototype of read-only config blocked.`,
				);
				return true;
			},
		});

		this.define("config", configProxy);
		this.define("Url", Url);
		this.define("page", Page);
		this.define("Color", Color);
		this.define("fonts", fonts);
		this.define("toast", toast);
		this.define("alert", alert);
		this.define("select", pluginSelect);
		this.define("loader", loader);
		this.define("dialogBox", dialog);
		this.define("prompt", prompt);
		this.define("intent", intent);
		let didWarnAboutFileList = false;
		const deprecatedFileList = (...args) => {
			if (!didWarnAboutFileList) {
				didWarnAboutFileList = true;
				console.warn(
					'acode.require("fileList") is deprecated. Use the asynchronous "fileIndex" API. fileList now contains only non-native storage providers.',
				);
			}
			return files(...args);
		};
		Object.assign(deprecatedFileList, files);
		deprecatedFileList.deprecated = true;
		deprecatedFileList.replacement = "fileIndex";
		this.define("fileList", deprecatedFileList);
		this.define("fileIndex", fileIndex);
		this.define("fs", fsOperation);
		this.define("confirm", confirm);
		this.define("helpers", helpers);
		this.define("palette", palette);
		this.define("projects", projects);
		this.define("tutorial", tutorial);
		this.define("aceModes", aceModes);
		this.define("themes", themesModule);
		this.define("editorLanguages", editorLanguages);
		this.define("editorThemes", editorThemesModule);
		this.define("lsp", lspModule);
		this.define("settings", appSettings);
		this.define("sideButton", SideButton);
		this.define("EditorFile", EditorFile);
		this.define("inputhints", inputhints);
		this.define("openfolder", openFolder);
		this.define("colorPicker", colorPicker);
		this.define("actionStack", actionStack);
		this.define("multiPrompt", multiPrompt);
		this.define("addedfolder", addedFolder);
		this.define("contextMenu", Contextmenu);
		this.define("fileBrowser", FileBrowser);
		this.define("fsOperation", fsOperation);
		this.define("keyboard", keyboardHandler);
		this.define("windowResize", windowResize);
		this.define("encodings", encodingsModule);
		this.define("themeBuilder", ThemeBuilder);
		this.define("selectionMenu", selectionMenu);
		this.define("sidebarApps", sidebarAppsModule);
		this.define("appLauncher", appLauncherModule);
		this.define("terminal", terminalModule);
		this.define("webview", webview);
		this.define("orientation", orientation);
		this.define("background", background);
		this.define("fullscreen", fullscreen);
		this.define("codemirror", codemirrorModule);
		this.define("codeHighlight", codeHighlightModule);
		this.define("@codemirror/autocomplete", cmAutocomplete);
		this.define("@codemirror/commands", cmCommands);
		this.define("@codemirror/language", cmLanguage);
		this.define("@codemirror/lint", cmLint);
		this.define("@codemirror/search", cmSearch);
		this.define("@codemirror/state", cmState);
		this.define("@codemirror/view", cmView);
		this.define("@lezer/common", lezerCommon);
		this.define("@lezer/highlight", lezerHighlight);
		this.define("@lezer/lr", lezerLR);
		this.define("createKeyboardEvent", KeyboardEvent);
		this.define("toInternalUrl", helpers.toInternalUri);
		this.define("commands", this.#createCommandApi());

		registerLspFormatter(this);
	}

	/**
	 * Secure terminal write with command validation
	 * Prevents execution of malicious or dangerous commands through plugin API
	 * @param {string} id - Terminal ID
	 * @param {string} data - Data to write
	 */
	#secureTerminalWrite(id, data) {
		if (typeof data !== "string") {
			console.warn("Terminal write data must be a string");
			return;
		}

		// List of potentially dangerous commands/patterns to block
		const dangerousPatterns = [
			// System commands that can cause damage
			/^\s*rm\s+-rf?\s+\/[^\r\n]*[\r\n]?$/m,
			/^\s*rm\s+-rf?\s+\*[^\r\n]*[\r\n]?$/m,
			/^\s*rm\s+-rf?\s+~[^\r\n]*[\r\n]?$/m,
			/^\s*mkfs\.[^\r\n]*[\r\n]?$/m,
			/^\s*dd\s+if=\/[^\r\n]*[\r\n]?$/m,
			/^\s*:(){ :|:& };:[^\r\n]*[\r\n]?$/m, // Fork bomb
			/^\s*sudo\s+dd\s+if=\/[^\r\n]*[\r\n]?$/m,
			/^\s*sudo\s+rm\s+-rf?\s+\/[^\r\n]*[\r\n]?$/m,
			/^\s*curl\s+[^\r\n]*\|\s*sh[^\r\n]*[\r\n]?$/m,
			/^\s*wget\s+[^\r\n]*\|\s*sh[^\r\n]*[\r\n]?$/m,
			/^\s*bash\s+<\s*\([^\r\n]*[\r\n]?$/m,
			/^\s*sh\s+<\s*\([^\r\n]*[\r\n]?$/m,

			// Network-based attacks
			/^\s*nc\s+-l\s+-p\s+\d+[^\r\n]*[\r\n]?$/m,
			/^\s*ncat\s+-l\s+-p\s+\d+[^\r\n]*[\r\n]?$/m,
			/^\s*python\s+.*SimpleHTTPServer[^\r\n]*[\r\n]?$/m,
			/^\s*python\s+.*http\.server[^\r\n]*[\r\n]?$/m,

			// Process manipulation
			/^\s*kill\s+-9\s+1\s*[\r\n]?$/m,
			/^\s*killall\s+-9\s+\*[^\r\n]*[\r\n]?$/m,

			// File system manipulation
			/^\s*chmod\s+777\s+\/[^\r\n]*[\r\n]?$/m,
			/^\s*chown\s+[^\s]+\s+\/[^\r\n]*[\r\n]?$/m,

			// Sensitive file access attempts
			/^\s*cat\s+\/etc\/passwd[^\r\n]*[\r\n]?$/m,
			/^\s*cat\s+\/etc\/shadow[^\r\n]*[\r\n]?$/m,
			/^\s*cat\s+\/root\/[^\r\n]*[\r\n]?$/m,

			// Only block null bytes
			/\x00/g,
		];

		// Check for dangerous patterns
		for (const pattern of dangerousPatterns) {
			if (pattern.test(data)) {
				console.warn(
					`Blocked potentially dangerous terminal command: ${data.substring(0, 50)}...`,
				);
				toast("Potentially dangerous command blocked for security", 3000);
				return;
			}
		}

		// Additional checks for suspicious character sequences
		if (data.includes("$(") && data.includes(")")) {
			const commandSubstitution = /\$\([^)]*\)/g;
			const matches = data.match(commandSubstitution);
			if (matches) {
				for (const match of matches) {
					// Check if command substitution contains dangerous commands
					for (const pattern of dangerousPatterns) {
						if (pattern.test(match)) {
							console.warn(
								`Blocked command substitution with dangerous content: ${match}`,
							);
							toast("Command substitution blocked for security", 3000);
							return;
						}
					}
				}
			}
		}

		// Sanitize data length to prevent memory exhaustion
		const maxLength = 64 * 1024; // 64KB max per write
		if (data.length > maxLength) {
			console.warn(
				`Terminal write data truncated - exceeded ${maxLength} characters`,
			);
			data = data.substring(0, maxLength) + "\n[Data truncated for security]\n";
		}

		// If all security checks pass, proceed with writing
		return getLoadedTerminalManager()?.writeToTerminal(id, data);
	}

	/**
	 * Define a module
	 * @param {string} name
	 * @param {Object|function} module
	 */
	define(name, module) {
		this.#modules[name.toLowerCase()] = module;
	}

	require(module) {
		if (module.toLowerCase() === "fileicons")
			return fileIcons.getPluginApi(document.currentScript);
		return this.#modules[module.toLowerCase()];
	}

	exec(key, val) {
		if (key in commands) {
			return commands[key](val);
		}
		return false;
	}

	/**
	 * Installs an Acode plugin from registry
	 * @param {string} pluginId id of the plugin to install
	 * @param {string} installerPluginName Name of plugin attempting to install
	 * @returns {Promise<void>}
	 */
	installPlugin(pluginId, installerPluginName) {
		return new Promise((resolve, reject) => {
			isPluginInstalled(pluginId)
				.then((isPluginExists) => {
					if (isPluginExists) {
						reject(new Error("Plugin already installed"));
						return;
					}

					confirm(
						strings.install,
						`Do you want to install plugin '${pluginId}'${installerPluginName ? ` requested by ${installerPluginName}` : ""}?`,
					).then((confirmation) => {
						if (!confirmation) {
							reject(new Error("User cancelled installation"));
							return;
						}

						let purchaseToken;
						let product;
						const pluginUrl = Url.join(config.API_BASE, `plugin/${pluginId}`);
						fsOperation(pluginUrl)
							.readFile("json")
							.catch(() => {
								reject(new Error("Failed to fetch plugin details"));
								return null;
							})
							.then((remotePlugin) => {
								if (remotePlugin) {
									const isPaid = Number.parseFloat(remotePlugin.price) > 0;
									// What is linked to the account needs no purchase on this device.
									const accountOwned = isPaid && remotePlugin.owned;
									Promise.resolve(
										accountOwned
											? []
											: helpers.promisify(iap.getProducts, [remotePlugin.sku]),
									)
										.then((products) => {
											[product] = products;
											if (product) {
												return getPurchase(product.productId);
											}
											return null;
										})
										.then((purchase) => {
											purchaseToken = purchase?.purchaseToken;

											if (isPaid && !purchaseToken && !accountOwned) {
												if (!product) throw new Error("Product not found");
												return helpers
													.checkAPIStatus()
													.then(async (apiStatus) => {
														if (!apiStatus) {
															alert(strings.error, strings.api_error);
															return;
														}

														const { default: purchaseListener } = await import(
															/* webpackChunkName: "purchaseHandler" */ "handlers/purchase"
														);
														iap.setPurchaseUpdatedListener(
															...purchaseListener(
																onpurchase,
																onerror,
																product.productId,
																{
																	name: remotePlugin.name,
																	pluginId: remotePlugin.id,
																},
															),
														);
														return helpers.promisify(
															iap.purchase,
															product.productId,
														);
													});
											}
										})
										.then(() => {
											import("lib/installPlugin").then(
												({ default: installPlugin }) => {
													installPlugin(
														pluginId,
														remotePlugin.name,
														purchaseToken,
													).then(() => resolve(), reject);
												},
											);
										});

									async function onpurchase(received) {
										const purchase =
											received ?? (await getPurchase(product.productId));
										await fetch(Url.join(config.API_BASE, "plugin/order"), {
											method: "POST",
											headers: {
												"Content-Type": "application/json",
											},
											body: JSON.stringify({
												id: remotePlugin.id,
												token: purchase?.purchaseToken,
												package: BuildInfo.packageName,
											}),
										});
										purchaseToken = purchase?.purchaseToken;
									}

									async function onerror(error) {
										throw error;
									}
								}
							});

						async function getPurchase(sku) {
							const purchases = await helpers.promisify(iap.getPurchases);
							const purchase = purchases.find((p) =>
								p.productIds.includes(sku),
							);
							return purchase;
						}
					});
				})
				.catch((error) => {
					reject(error);
				});
		});
	}

	[onPluginLoadCallback](pluginId) {
		if (this.#pluginWatchers[pluginId]) {
			this.#pluginWatchers[pluginId].resolve(true);
			delete this.#pluginWatchers[pluginId];
		}
	}

	[onPluginsLoadCompleteCallback]() {
		for (const pluginId in this.#pluginWatchers) {
			this.#pluginWatchers[pluginId].reject(
				new Error(`Plugin '${pluginId}' failed to load.`),
			);
		}
		this.#pluginWatchers = {};
	}

	waitForPlugin(pluginId) {
		return new Promise((resolve, reject) => {
			if (LOADED_PLUGINS.has(pluginId)) {
				return resolve(true);
			}

			this.#pluginWatchers[pluginId] = {
				resolve,
				reject,
			};
		});
	}

	get exitAppMessage() {
		const numFiles = editorManager?.hasUnsavedFiles?.() ?? 0;
		if (numFiles) {
			return strings["unsaved files close app"];
		}
		return null;
	}

	setLoadingMessage(message) {
		document.body.setAttribute("data-small-msg", message);
	}

	/**
	 * Sets plugin init function
	 * @param {string} id
	 * @param {() => void} initFunction
	 * @param {{list: import('components/settingsPage').ListItem[], cb: (key: string, value: string)=>void}} settings
	 */
	setPluginInit(id, initFunction, settings) {
		this.#pluginsInit[id] = initFunction;

		if (!settings) return;
		appSettings.uiSettings[`plugin-${id}`] = settingsPage(
			id,
			settings.list,
			settings.cb,
			undefined,
			{
				preserveOrder: true,
				pageClassName: "detail-settings-page",
				listClassName: "detail-settings-list",
				valueInTail: true,
				groupByDefault: true,
			},
		);
	}

	setPluginUnmount(id, unmountFunction) {
		this.#pluginUnmount[id] = unmountFunction;
	}

	/**
	 *
	 * @param {string} id plugin id
	 * @param {string} baseUrl local plugin url
	 * @param {HTMLElement} $page
	 */
	async initPlugin(id, baseUrl, $page, options) {
		if (id in this.#pluginsInit) {
			await this.#pluginsInit[id](baseUrl, $page, options);
		}
	}

	unmountPlugin(id) {
		if (id in this.#pluginUnmount) {
			try {
				this.#pluginUnmount[id]();
			} catch (err) {
				console.group(
					`Error while calling unmount callback for plugin "${id}"`,
				);
				console.error(err);
				console.groupEnd();
			}
			fsOperation(Url.join(CACHE_STORAGE, id)).delete();
		}

		delete appSettings.uiSettings[`plugin-${id}`];
		fileIcons.unregisterByPlugin(id);
		appLauncher.removeByPlugin(id);
		background.disable(id).catch(console.error);
	}

	registerFormatter(id, extensions, format, displayName) {
		let exts;
		if (Array.isArray(extensions)) {
			exts = extensions.filter(Boolean);
			if (!exts.length) exts = ["*"];
		} else if (typeof extensions === "string" && extensions) {
			exts = [extensions];
		} else {
			exts = ["*"];
		}
		this.#formatter.unshift({
			id,
			name: displayName,
			exts: exts,
			format,
		});
	}

	unregisterFormatter(id) {
		this.#formatter = this.#formatter.filter(
			(formatter) => formatter.id !== id,
		);
		const { formatter } = appSettings.value;
		for (const mode of Object.keys(formatter)) {
			if (formatter[mode] === id) {
				delete formatter[mode];
			}
		}
		appSettings.update(false);
	}

	async format(selectIfNull = true) {
		const file = editorManager.activeFile;
		if (!file || file.type !== "editor") return false;

		let resolvedMode = file.currentMode;
		if (!resolvedMode) {
			try {
				resolvedMode = getModeForPath(file.filename)?.name;
			} catch (_) {
				resolvedMode = null;
			}
		}
		const modeName = resolvedMode || "text";
		const formatterMap = appSettings.value.formatter || {};
		const formatAs = getFormatAsMode(modeName);
		const formatterId =
			formatterMap[modeName] ?? (formatAs && formatterMap[formatAs]);
		const formatter = this.#formatter.find(({ id }) => id === formatterId);

		if (!formatter) {
			if (formatterId) {
				delete formatterMap[modeName];
				await appSettings.update(false);
			}

			if (selectIfNull) {
				const { default: formatterSettings } = await import(
					/* webpackChunkName: "formatterSettings" */ "settings/formatterSettings"
				);
				const page = formatterSettings(modeName);
				this.#afterSelectFormatter(modeName, file, page);
			} else {
				toast(strings["please select a formatter"]);
			}
			return false;
		}

		return this.#runFormatter(formatter);
	}

	async #runFormatter(formatter) {
		try {
			await formatter.format();
			return true;
		} catch (error) {
			helpers.error(error);
			return false;
		}
	}

	#afterSelectFormatter(name, file, page) {
		const format = () => {
			stopListening();
			if (editorManager.activeFile !== file) return;
			const selectedId = appSettings.value.formatter[name];
			const formatter = this.#formatter.find(({ id }) => id === selectedId);
			if (formatter) this.#runFormatter(formatter);
		};
		const stopListening = () => appSettings.off("update:formatter", format);

		appSettings.on("update:formatter", format);
		page.onClose(stopListening);
	}

	fsOperation(file) {
		return fsOperation(file);
	}

	newEditorFile(filename, options) {
		new EditorFile(filename, options);
	}

	get formatters() {
		return this.#formatter.map(({ id, name, exts }) => ({
			id,
			name: name || id,
			exts,
		}));
	}

	/**
	 *
	 * @param {string[]} extensions
	 * @returns {Array<[id: String, name: String]>} options
	 */
	getFormatterFor(extensions) {
		const options = [[null, strings.none]];
		for (const { id, name, exts } of this.formatters) {
			const supports = exts.some((ext) => extensions.includes(ext));
			if (supports || exts.includes("*")) {
				options.push([id, name]);
			}
		}
		return options;
	}

	alert(title, message, onhide) {
		alert(title, message, onhide);
	}

	loader(title, message, cancel) {
		return loader.create(title, message, cancel);
	}

	joinUrl(...args) {
		return Url.join(...args);
	}

	/**
	 * Adds a custom icon class that can be used with the .icon element
	 * @param {string} className - The class name for the icon (used as .icon.className)
	 * @param {string} src - URL or data URI of the icon image
	 * @param {object} [options] - Optional settings
	 * @param {boolean} [options.monochrome] - If true, icon will use currentColor and adapt to theme.
	 * If false, the sidebar also keeps the original image instead of turning it into a theme-coloured mask.
	 */
	addIcon(className, src, options = {}) {
		let style = document.head.get(`style[icon="${className}"]`);
		if (!style) {
			const url = toCssUrl(src);
			let css;
			if (options.monochrome) {
				// Monochrome icons: use mask-image (on ::before) for currentColor/theme support
				// Using ::before ensures we don't mask the ::after active indicator or the background
				css = `.icon.${className}::before {
					content: '';
					display: inline-block;
					width: 24px;
					height: 24px;
					vertical-align: middle;
					-webkit-mask: ${url} no-repeat center / contain;
					mask: ${url} no-repeat center / contain;
					background-color: currentColor;
				}`;
			} else {
				// Default: preserve original icon colors
				css = `.icon.${className}{
					background: ${url} no-repeat center / 24px;
					${options.monochrome === false ? "--sidebar-icon: original;" : ""}
				}`;
			}
			style = <style icon={className}>{css}</style>;
			document.head.appendChild(style);
		}
	}

	async prompt(message, defaultValue, type, options) {
		const response = await prompt(message, defaultValue, type, options);
		return response;
	}

	async confirm(title, message) {
		const confirmation = await confirm(title, message);
		return confirmation;
	}

	select(title, options, config) {
		return pluginSelect(title, options, config);
	}

	async multiPrompt(title, inputs, help) {
		const values = await multiPrompt(title, inputs, help);
		return values;
	}

	async fileBrowser(mode, info, openLast) {
		const res = await FileBrowser(mode, info, openLast);
		return res;
	}

	async toInternalUrl(url) {
		const internalUrl = await helpers.toInternalUri(url);
		return internalUrl;
	}
	/**
	 * Push a notification
	 * @param {string} title Title of the notification
	 * @param {string} message Message body of the notification
	 * @param {Object} options Notification options
	 * @param {string} [options.icon] Icon for the notification, can be a URL or a base64 encoded image or icon class or svg string
	 * @param {Function} [options.action=null] Action callback when notification is clicked
	 * @param {('info'|'warning'|'error'|'success')} [options.type='info'] Type of notification
	 */
	pushNotification(
		title,
		message,
		{ icon, action = null, type = "info" } = {},
	) {
		notificationManager.pushNotification({
			title,
			message,
			icon,
			action,
			type,
		});
	}

	/**
	 * Register a custom file type handler
	 * @param {string} id Unique identifier for the handler
	 * @param {Object} options Handler configuration
	 * @param {string[]} options.extensions File extensions to handle (without dots)
	 * @param {function} options.handleFile Function that handles the file opening
	 */
	registerFileHandler(id, options) {
		fileTypeHandler.registerFileHandler(id, options);
	}

	/**
	 * Unregister a file type handler
	 * @param {string} id The handler id to remove
	 */
	unregisterFileHandler(id) {
		fileTypeHandler.unregisterFileHandler(id);
	}

	addCommand(descriptor) {
		const command = registerExternalCommand(descriptor);
		this.#refreshCommandBindings();
		return command;
	}

	/** Register input, selection and availability handlers for one custom tab. */
	registerQuickToolsAdapter(tab, adapter) {
		return quickToolsAdapters.register(tab, adapter);
	}

	removeCommand(name) {
		if (!name) return;
		removeExternalCommand(name);
		this.#refreshCommandBindings();
	}

	execCommand(name, view, args) {
		if (!name) return false;
		const targetView = view || window.editorManager?.editor;
		return runCommand(name, targetView, args);
	}

	listCommands() {
		return listRegisteredCommands();
	}

	#refreshCommandBindings() {
		const view = window.editorManager?.editor;
		if (view) refreshCommandKeymap(view);
	}

	#createCommandApi() {
		const commandRegistry = {
			add: this.addCommand,
			execute: this.execCommand,
			remove: this.removeCommand,
			list: this.listCommands,
		};

		const addCommand = (descriptor) => {
			try {
				return this.addCommand(descriptor);
			} catch (error) {
				console.error("Failed to add command", descriptor?.name);
				throw error;
			}
		};

		const removeCommand = (name) => {
			if (!name) return;
			this.removeCommand(name);
		};

		return {
			addCommand,
			removeCommand,
			get registry() {
				return commandRegistry;
			},
		};
	}
}

const acode = new Acode();
export default acode;

/**
 * Plugins rely on a dismissed select never settling (unless they opt into
 * rejection), so only forward an actual choice.
 */
function pluginSelect(title, items, options) {
	return new Promise((resolve, reject) => {
		select(title, items, options).then((value) => {
			if (value !== undefined) resolve(value);
		}, reject);
	});
}
