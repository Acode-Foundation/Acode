// Must run first so developer tools can show logs from the whole startup.
import "lib/startupLogBuffer";
// core-js/stable is installed by native.js, which boot.js always loads first.
import "html-tag-js/dist/polyfill";

import "./main.scss";
import "res/icons/style.css";
import "res/file-icons/style.css";
import "styles/overrideAceStyle.scss";
import "styles/wideScreen.scss";
// Editor tabs use a shadow root that only links build/main.css.
import "pages/welcome/welcome.scss";
// Terminal code loads on demand; keep its styles in main.css as before.
import "@xterm/xterm/css/xterm.css";

import "lib/polyfill";
import "cm/supportedModes";
import "components/WebComponents";
import "handlers/editorWorkaround";

import fsOperation from "fileSystem";
import sidebarApps from "sidebarApps";
import { setKeyBindings } from "cm/commandRegistry";
import { hasConnectedServers } from "cm/lsp/connectionState";
import {
	getModeForPath,
	getModes,
	getModesByName,
	initModes,
} from "cm/modelist";
import Contextmenu from "components/contextmenu";
import Sidebar from "components/sidebar";
import { loadTerminalManager } from "components/terminal/loader";
import tile from "components/tile";
import toast from "components/toast";
import { initIconTooltips } from "components/tooltip";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import intentHandler, {
	processPendingIntents,
	startPluginGracePeriod,
} from "handlers/intent";
import keyboardHandler, { keydownState } from "handlers/keyboard";
import quickToolsInit from "handlers/quickToolsInit";
import installSwipeBack from "handlers/swipeBack";
import windowResize from "handlers/windowResize";
import acode from "lib/acode";
import parseAcodeAPIURL from "lib/acodeApi";
import actionStack from "lib/actionStack";
import adRewards from "lib/adRewards";
import ajax from "lib/ajax";
import applySettings from "lib/applySettings";
import checkFiles from "lib/checkFiles";
import { canSaveFile } from "lib/commands";
import config from "lib/config";
import EditorFile from "lib/editorFile";
import EditorManager from "lib/editorManager";
import fileIcons from "lib/fileIcons";
import { initFileList } from "lib/fileList";
import fonts from "lib/fonts";
import lang from "lib/lang";
import loadPlugins from "lib/loadPlugins";
import Logger from "lib/logger";
import notificationManager from "lib/notificationManager";
import openFolder, { addedFolder } from "lib/openFolder";
import platform from "lib/platform";
import { recoverPluginSwaps } from "lib/pluginStorage";
import { needsSync, readState, setupDefaults } from "lib/preinstall/state";
import { registerPrettierFormatter } from "lib/registerPrettierFormatter";
import restoreFiles from "lib/restoreFiles";
import reviewPrompt from "lib/reviewPrompt";
import settings from "lib/settings";
import { migrateLegacySftpProfiles } from "lib/sftpProfiles";
import startAd, {
	BANNER_SUPPRESSION_REASON,
	setBannerSuppressed,
} from "lib/startAd";
import { discardStartupLogs } from "lib/startupLogBuffer";
import verifyProPurchase from "lib/verifyProPurchase";
import mustache from "mustache";
import themes from "theme/list";
import { initHighlighting } from "utils/codeHighlight";
import { getEncoding, initEncodings } from "utils/encodings";
import helpers from "utils/helpers";
import { INSTALL_SOURCE_PLAY, isPlayStoreInstall } from "utils/installSource";
import loadPolyFill from "utils/polyfill";
import Url from "utils/Url";
import $_fileMenu from "views/file-menu.hbs";
import $_menu from "views/menu.hbs";
import auth, { loginEvents } from "./lib/auth";

/**
 * Settles once the startup purchase check can no longer change Pro status
 * (or has timed out). Plugins wait for it so they initialize with that value.
 */
let proStatusReady = Promise.resolve();

const oldPreventDefault = TouchEvent.prototype.preventDefault;
const previousVersionCode = Number.parseInt(localStorage.versionCode, 10);
const logger = new Logger();

ajax.response = (xhr) => {
	return xhr.response;
};

ajax.configure = (xhr, url) => {
	if (parseAcodeAPIURL(url, window.location.href)) {
		xhr.withCredentials = true;
	}
};

TouchEvent.prototype.preventDefault = function () {
	if (this.cancelable) {
		oldPreventDefault.bind(this)();
	}
};

loadPolyFill.apply(window);
loginEvents.addListener(onLogin);
window.addEventListener("resize", windowResize);
document.addEventListener("pause", pauseHandler);
document.addEventListener("resume", resumeHandler);
document.addEventListener("keydown", keyboardHandler);
document.addEventListener("deviceready", onDeviceReady);
document.addEventListener("backbutton", backButtonHandler);
document.addEventListener("menubutton", menuButtonHandler);
if (platform.isIOS) installSwipeBack();

async function ensurePermission(permission) {
	try {
		const granted = await helpers.promisify(system.hasPermission, permission);
		if (!granted) {
			await helpers.promisify(system.requestPermission, permission);
		}
	} catch (error) {
		logger.log(
			"error",
			`Failed to request permission ${permission}: ${error.message || error}`,
		);
	}
}

async function onDeviceReady() {
	const isFreePackage = platform.isIOS
		? __FREE__
		: /(free)$/.test(BuildInfo.packageName);
	const oldResolveURL = window.resolveLocalFileSystemURL;
	const {
		externalCacheDirectory, //
		externalDataDirectory,
		cacheDirectory,
		dataDirectory,
	} = Bridge.file;

	async function resolveStorageDir(preferred, fallback) {
		if (!preferred) return fallback;
		const fs = fsOperation(preferred);
		if (!fs) return fallback;
		try {
			await fs.stat();
			return preferred;
		} catch (error) {
			logger.log(
				"warn",
				`Storage dir unavailable (${preferred}), falling back to ${fallback}: ${error.message || error}`,
			);
			return fallback;
		}
	}

	// Start the purchase check first so it runs alongside the rest of startup
	// instead of blocking it. StoreKit verifies cached entitlements even when
	// the device is offline, so iOS never trusts the stored flag.
	config.HAS_PRO =
		!isFreePackage || (!platform.isIOS && localStorage.acode_pro === "true");
	const proPurchaseCheck = verifyProPurchase(isFreePackage, logger);
	// Paid builds are always Pro, so only a free build's check can change it.
	proStatusReady = isFreePackage ? proPurchaseCheck : Promise.resolve();

	// These native calls are independent, so run them together.
	const [dataStorage, cacheStorage, installSource, androidSdkInt] =
		await Promise.all([
			resolveStorageDir(externalDataDirectory, dataDirectory),
			resolveStorageDir(externalCacheDirectory, cacheDirectory),
			getInstallSource(),
			getAndroidSdkInt(),
			initEncodings(), // important to load encodings before anything else
		]);

	window.app = document.body;
	window.root = tag.get("#root");
	window.addedFolder = addedFolder;
	window.editorManager = null;
	window.toast = toast;
	window.ASSETS_DIRECTORY = Url.join(
		Bridge.file.applicationDirectory,
		"bundle",
	);
	window.DATA_STORAGE = dataStorage;
	window.CACHE_STORAGE = cacheStorage;

	window.PLUGIN_DIR = Url.join(DATA_STORAGE, "plugins");
	window.KEYBINDING_FILE = Url.join(DATA_STORAGE, ".key-bindings.json");
	window.log = logger.log.bind(logger);

	// Capture synchronous errors
	window.addEventListener("error", (event) => {
		const errorMsg = `Error: ${event.message}, Source: ${event.filename}, Line: ${event.lineno}, Column: ${event.colno}, Stack: ${event.error?.stack || "N/A"}`;
		window.log("error", errorMsg);
	});
	// Capture unhandled promise rejections
	window.addEventListener("unhandledrejection", (event) => {
		window.log(
			"error",
			`Unhandled rejection: ${event.reason ? (event.reason.message ?? event.reason) : "Unknown reason"}\nStack: ${event.reason?.stack ?? "No stack available"}`,
		);
	});

	Object.defineProperty(window, "appInstallSource", {
		get() {
			return installSource;
		},
		set() {
			console.warn("appInstallSource is readonly");
		},
		configurable: false,
		enumerable: false,
	});

	window.ANDROID_SDK_INT = androidSdkInt;
	window.DOES_SUPPORT_THEME = (() => {
		const $testEl = (
			<div
				style={{
					height: "var(--test-height)",
					width: "var(--test-height)",
				}}
			/>
		);
		document.body.append($testEl);
		const client = $testEl.getBoundingClientRect();

		$testEl.remove();

		if (client.height === 0) return false;
		return true;
	})();
	window.acode = acode;
	await adRewards.init();
	ensureAceCompatApi();

	if (platform.androidStorageAccess) {
		if (
			Number.isInteger(window.ANDROID_SDK_INT) &&
			window.ANDROID_SDK_INT < 33
		) {
			await ensurePermission("android.permission.READ_EXTERNAL_STORAGE");
			await ensurePermission("android.permission.WRITE_EXTERNAL_STORAGE");
		}
		await ensurePermission("android.permission.POST_NOTIFICATIONS");
	}

	const { versionCode } = BuildInfo;

	if (
		previousVersionCode != null &&
		!Number.isNaN(previousVersionCode) &&
		previousVersionCode !== versionCode
	) {
		system.clearCache();
	}

	if (!(await fsOperation(PLUGIN_DIR).exists())) {
		try {
			await fsOperation(DATA_STORAGE).createDirectory("plugins");
		} catch (error) {
			logger.log(
				"error",
				`Failed to create plugins directory, falling back to internal storage: ${error.message || error}`,
			);
			window.DATA_STORAGE = dataDirectory;
			window.CACHE_STORAGE = cacheDirectory;
			window.PLUGIN_DIR = Url.join(window.DATA_STORAGE, "plugins");
			window.KEYBINDING_FILE = Url.join(
				window.DATA_STORAGE,
				".key-bindings.json",
			);
			await fsOperation(window.DATA_STORAGE).createDirectory("plugins");
		}
	}

	if (__PREINSTALLED_PLUGINS__.length) {
		try {
			setupDefaults(__PREINSTALLED_PLUGINS__);
		} catch (error) {
			console.warn("Could not initialize plugin setup", error);
		}
	}
	localStorage.versionCode = versionCode;

	try {
		await setDebugInfo();
	} catch (e) {
		console.error(e);
	}

	acode.setLoadingMessage("Loading settings...");

	window.resolveLocalFileSystemURL = function (url, ...args) {
		oldResolveURL.call(this, Url.safe(url), ...args);
	};

	setTimeout(async () => {
		if (document.body.classList.contains("loading")) {
			window.log("warn", "App is taking unexpectedly long time!");
			document.body.setAttribute(
				"data-small-msg",
				"This is taking unexpectedly long time!",
			);
		}
	}, 1000 * 10);

	acode.setLoadingMessage("Loading settings...");
	await settings.init();
	fileIcons.bindSettings(settings);
	fileIcons.syncFromSettings();
	themes.init();
	initHighlighting();

	// Inject default terminal font face early so browser preloads it
	fonts.injectFontFace("MesloLGS NF Regular");

	registerPrettierFormatter();

	acode.setLoadingMessage("Loading language...");
	await lang.set(settings.value.lang);

	acode.setLoadingMessage("Securing SFTP profiles...");
	const sftpMigration = await migrateLegacySftpProfiles();
	if (sftpMigration.failures.length) {
		for (const failure of sftpMigration.failures) {
			logger.log(
				"error",
				`SFTP profile migration failed for ${failure.username}@${failure.hostname}: ${failure.message}`,
			);
		}
	}

	// Developer tools start once the editor is visible (see onAppRendered).
	if (!settings.value.developerMode) discardStartupLogs();

	try {
		await loadApp();
		if (sftpMigration.failures.length) {
			showSftpMigrationReport(sftpMigration);
		}
	} catch (error) {
		window.log("error", error);
		toast(`Error: ${error.message}`);
	} finally {
		// Only the purchase check can upgrade a non-Pro user, so settle it before
		// the UI is usable: restoreTheme() resets a paid theme while HAS_PRO is
		// false.
		if (!config.HAS_PRO) {
			await proPurchaseCheck;
		}
		// Reveal the app once it has rendered a frame, then load the rest.
		requestAnimationFrame(() =>
			requestAnimationFrame(() => void onAppRendered(proPurchaseCheck)),
		);
	}

	await promptUpdateCheckConsent();

	// Check for app updates
	if (
		platform.apkUpdates &&
		!isPlayStoreInstall() &&
		settings.value.checkForAppUpdates &&
		navigator.onLine
	) {
		Bridge.http.sendRequest(
			"https://api.github.com/repos/Acode-Foundation/Acode/releases/latest",
			{
				method: "GET",
				responseType: "json",
			},
			(response) => {
				const release = response.data;
				// assuming version is in format v1.2.3
				const versionFormat = /^v?(\d+(?:\.\d+)*)/;
				const latestVersion = release.tag_name
					.match(versionFormat)?.[1]
					.split(".")
					.map(Number);
				const currentVersion = BuildInfo.version
					.match(versionFormat)?.[1]
					.split(".")
					.map(Number);
				if (!(latestVersion && currentVersion)) {
					window.log(
						"error",
						"Failed to parse version while checking for updates.",
					);
					return;
				}

				let hasUpdate = false;
				for (let i = 0; i < latestVersion.length; i++) {
					const latest = latestVersion[i];
					const current = currentVersion[i] || 0;
					if (latest > current) {
						hasUpdate = true;
						break;
					} else if (latest < current) {
						break;
					}
				}

				if (hasUpdate) {
					acode.pushNotification(
						strings["update available"],
						strings["update available info"].replace(
							/\{version\}/,
							release.tag_name,
						),
						{
							icon: "update",
							type: "warning",
							action: () => {
								system.openInBrowser(release.html_url);
							},
						},
					);
				}
			},
			(err) => {
				window.log("error", "Failed to check for updates");
				window.log("error", err);
			},
		);
	}
	const { default: checkPluginsUpdate } = await import(
		/* webpackChunkName: "checkPluginsUpdate" */ "lib/checkPluginsUpdate"
	);
	checkPluginsUpdate()
		.then((updates) => {
			if (!updates.length) return;
			acode.pushNotification(
				strings["plugin updates"],
				getUpdateMessage(updates.length),
				{
					icon: "extension",
					action: async () => {
						const { default: plugins } = await import(
							/* webpackChunkName: "plugins" */ "pages/plugins"
						);
						plugins(updates);
					},
				},
			);
		})
		.catch(console.error);
}

async function getInstallSource() {
	try {
		return await helpers.promisify(system.getInstaller);
	} catch (error) {
		console.error(error);
		return INSTALL_SOURCE_PLAY;
	}
}

async function getAndroidSdkInt() {
	try {
		return await new Promise((resolve, reject) =>
			system.getAndroidVersion(resolve, reject),
		);
	} catch (error) {
		return Number.parseInt(device.version);
	}
}

/**
 * Hides the splash and loads everything that is not needed for the first
 * frame: plugins, login state and ads.
 * @param {Promise<void>} proPurchaseCheck
 */
async function onAppRendered(proPurchaseCheck) {
	reviewPrompt.recordLaunch();
	document.body.removeAttribute("data-small-msg");
	app.classList.remove("loading", "splash");
	if (typeof iap !== "undefined") {
		void proPurchaseCheck
			.then(() => import("pages/sponsor/recovery"))
			.then(({ default: startSponsorRecovery }) => startSponsorRecovery())
			.catch(console.error);
	}
	if (settings.value.developerMode) setTimeout(startDevTools);

	// load plugins
	startPluginGracePeriod();
	try {
		// Plugins may use the synchronous terminal APIs, so have them ready.
		await loadTerminalManager().catch((error) => {
			console.error("Failed to load terminal module:", error);
		});
		await proStatusReady;
		if (__PREINSTALLED_PLUGINS__.length) {
			await recoverPreinstalls().catch(console.warn);
		}
		await loadPlugins();
		fileIcons.refreshRenderedIcons();
		// Ensure at least one sidebar app is active after all plugins are loaded
		// This handles cases where the stored section was from an uninstalled plugin
		sidebarApps.ensureActiveApp();

		// Re-emit events for active file after plugins are loaded
		const { activeFile } = editorManager;
		for (const file of editorManager.files) {
			if (file?.type === "editor") {
				file.setMode();
			}
		}
		editorManager.reapplyActiveFile();
		if (activeFile?.uri) {
			if (activeFile.loaded && !activeFile.loading) {
				editorManager.emit("file-loaded", activeFile);
			}
			// Re-emit switch-file event
			editorManager.emit("switch-file", activeFile);
		}
	} catch (error) {
		window.log("error", "Failed to load plugins!");
		window.log("error", error);
		toast("Failed to load plugins!");
	} finally {
		void processPendingIntents().catch(intentHandler.onError);
	}
	applySettings.afterRender();
	if (__PREINSTALLED_PLUGINS__.some(needsSync)) {
		void import("lib/preinstall")
			.then(({ startPreinstalls }) =>
				startPreinstalls(__PREINSTALLED_PLUGINS__),
			)
			.catch(console.warn);
	}

	// The purchase result must be applied before login can upgrade to Pro.
	await proPurchaseCheck;

	// Check login status before emitting events
	try {
		const user = await auth.getLoggedInUser();
		if (user) {
			if (Boolean(user.acode_pro)) {
				config.HAS_PRO = true;
			}
			loginEvents.emit();
		}
	} catch (error) {
		console.error("Error checking login status:", error);
	}

	fetchPromotions();
	startAd();
}

async function recoverPreinstalls() {
	const incomplete = __PREINSTALLED_PLUGINS__.filter(({ id }) => {
		const state = readState(id);
		return (
			state?.phase === "pending" ||
			state?.phase === "activating" ||
			state?.staged
		);
	});
	if (!incomplete.length) return;
	const { recover } = await import("lib/preinstall/storage");
	await Promise.all(
		incomplete.map(({ id }) => recover(id).catch(console.warn)),
	);
}

async function startDevTools() {
	try {
		const devTools = (await import("lib/devTools")).default;
		await devTools.init(false);
	} catch (error) {
		discardStartupLogs();
		console.error("Failed to initialize developer tools", error);
	}
}

function showSftpMigrationReport({
	failures,
	removedReferences,
	recoveredFiles,
}) {
	const details = failures
		.map(
			({ username, hostname, message }) =>
				`${escapeHtml(username)}@${escapeHtml(hostname)}: ${escapeHtml(message)}`,
		)
		.join("<br>");
	const recoveryMessage = recoveredFiles
		? `<br><br>${recoveredFiles} unsaved remote file${recoveredFiles === 1 ? " was" : "s were"} kept as a recovery tab.`
		: "";

	alert(
		"Some SFTP connections were removed",
		`Acode could not move ${failures.length} saved SFTP connection${failures.length === 1 ? "" : "s"} into encrypted storage. The affected connection data and ${removedReferences} saved reference${removedReferences === 1 ? " were" : "s were"} removed so Acode could start safely. Please add the connection${failures.length === 1 ? "" : "s"} again.<br><br>${details}${recoveryMessage}`,
	);
}

function escapeHtml(value) {
	return String(value)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#039;");
}

async function onLogin() {
	try {
		const user = await auth.getLoggedInUser();
		if (!user) return;
		if (Boolean(user.acode_pro)) {
			config.HAS_PRO = true;
		}
		if (config.HAS_PRO) {
			setBannerSuppressed(BANNER_SUPPRESSION_REASON.PRO, true);
		}
	} catch (error) {
		console.error(error);
	}
}

async function fetchPromotions() {
	try {
		const res = await fetch(`${config.API_BASE}/promotions`);
		if (res.ok) {
			const data = await res.json();
			if (Array.isArray(data)) {
				localStorage.setItem("cached_promotions", JSON.stringify(data));
			}
		}
	} catch (err) {
		console.debug("Failed to fetch promotions:", err);
	}
}

async function setDebugInfo() {
	const { version, versionCode } = BuildInfo;

	const userAgent = navigator.userAgent;
	const language = navigator.language;

	// Extract Android version
	const androidMatch = userAgent.match(/Android\s([0-9.]+)/);
	const androidVersion = androidMatch ? androidMatch[1] : "Unknown";

	// Extract Chrome/WebView version
	const chromeMatch = userAgent.match(/Chrome\/([0-9.]+)/);
	const webviewVersion = chromeMatch ? chromeMatch[1] : "Unknown";
	const webviewMajor = Number.parseInt(webviewVersion, 10);
	const minWebviewMajor = window.__ACODE_MIN_WEBVIEW_MAJOR__ || 84;
	const webviewStatus =
		Number.isFinite(webviewMajor) && webviewMajor < minWebviewMajor
			? ` (minimum supported: ${minWebviewMajor})`
			: "";

	const info = [
		`App: v${version} (${versionCode})`,
		platform.isIOS ? `iOS: ${device.version}` : `Android: ${androidVersion}`,
		platform.isIOS
			? `WebKit: ${userAgent.match(/AppleWebKit\/([0-9.]+)/)?.[1] || "Unknown"}`
			: `WebView: ${webviewVersion}${webviewStatus}`,
		`Language: ${language}`,
	].join("\n");

	document.body.setAttribute("data-version", info);
}

function getUpdateMessage(count) {
	return count === 1
		? strings["plugin updates singular"]
		: strings["plugin updates plural"].replace(/\{count\}/, count);
}

async function promptUpdateCheckConsent() {
	if (!platform.apkUpdates) return;
	try {
		if (isPlayStoreInstall()) {
			localStorage.setItem("checkForUpdatesPrompted", "true");

			if (settings.value.checkForAppUpdates) {
				await settings.update({ checkForAppUpdates: false }, false);
			}

			return;
		}

		if (Boolean(localStorage.getItem("checkForUpdatesPrompted"))) return;

		if (settings.value.checkForAppUpdates) {
			localStorage.setItem("checkForUpdatesPrompted", "true");
			return;
		}

		const message = strings["prompt update check consent message"];
		const shouldEnable = await confirm(strings?.confirm, message);

		localStorage.setItem("checkForUpdatesPrompted", "true");
		if (shouldEnable) {
			await settings.update({ checkForAppUpdates: true }, false);
		}
	} catch (error) {
		console.error("Failed to prompt for update check consent", error);
	}
}

async function loadApp() {
	let $mainMenu;
	let $fileMenu;
	const $editMenuToggler = (
		<span
			className="icon edit"
			attr-action="toggle-edit-menu"
			style={{ fontSize: "1.2em" }}
		/>
	);
	const $terminalInfo = platform.isIOS ? (
		<button
			className="icon info_outline"
			attr-data-action="terminal-info"
			attr-aria-label="About the iOS terminal"
			style={{ fontSize: "1.2em" }}
			onclick={() =>
				alert(
					"iOS terminal",
					"The iOS terminal runs Linux commands through emulation. Commands and tools may take longer to start or complete intensive work.",
				)
			}
		/>
	) : null;
	const $navToggler = (
		<span className="icon menu" attr-action="toggle-sidebar" />
	);
	const $menuToggler = (
		<span className="icon more_vert" attr-action="toggle-menu" />
	);
	const $header = tile({
		type: "header",
		text: "Acode",
		lead: $navToggler,
		tail: $menuToggler,
	});
	const $main = <main />;
	const $sidebar = <Sidebar container={$main} toggler={$navToggler} />;
	const $runBtn = (
		<span
			style={{ fontSize: "1.2em" }}
			className="icon play_arrow"
			attr-action="run"
			onclick={() => acode.exec("run")}
			oncontextmenu={() => acode.exec("run-file")}
		/>
	);
	const $floatingNavToggler = (
		<span
			id="sidebar-toggler"
			className="floating icon menu"
			onclick={() => acode.exec("toggle-sidebar")}
		/>
	);
	const $headerToggler = (
		<span className="floating icon keyboard_arrow_left" id="header-toggler" />
	);
	const folders = helpers.parseJSON(localStorage.folders);
	const files = helpers.parseJSON(localStorage.files) || [];
	const editorManager = await EditorManager($header, $main);

	const setMainMenu = () => {
		if ($mainMenu) {
			$mainMenu.removeEventListener("click", handleMenu);
			$mainMenu.destroy();
		}
		$mainMenu = createMainMenu({ top: "6px", toggler: $menuToggler });
		$mainMenu.addEventListener("click", handleMenu);
	};

	const setFileMenu = () => {
		if ($fileMenu) {
			$fileMenu.removeEventListener("click", handleMenu);
			$fileMenu.destroy();
		}
		$fileMenu = createFileMenu({ top: "6px", toggler: $editMenuToggler });
		$fileMenu.addEventListener("click", handleMenu);
	};

	acode.$headerToggler = $headerToggler;
	window.actionStack = actionStack.windowCopy();
	window.editorManager = editorManager;
	setMainMenu(settings.value.openFileListPos);
	setFileMenu(settings.value.openFileListPos);
	actionStack.onCloseApp = () => acode.exec("save-state");
	$headerToggler.onclick = function () {
		root.classList.toggle("show-header");
		this.classList.toggle("keyboard_arrow_left");
		this.classList.toggle("keyboard_arrow_right");
	};

	//#region rendering
	applySettings.beforeRender();
	root.appendOuter($header, $main, $floatingNavToggler, $headerToggler);
	//#endregion

	//#region Add event listeners
	initModes();
	quickToolsInit();
	editorManager.on("switch-file", initIconTooltips());
	sidebarApps.init($sidebar);
	await sidebarApps.loadApps();
	editorManager.onupdate = onEditorUpdate;
	root.on("show", mainPageOnShow);
	app.addEventListener("click", onClickApp);
	editorManager.on("rename-file", onFileUpdate);
	editorManager.on("switch-file", onFileUpdate);
	editorManager.on("file-loaded", onFileUpdate);
	navigator.app.overrideButton("menubutton", true);
	system.setIntentHandler(intentHandler, intentHandler.onError);
	system.getIntent(intentHandler, intentHandler.onError);
	settings.on("update:openFileListPos", () => {
		setMainMenu();
		setFileMenu();
	});
	settings.on("update:fullscreen", () => {
		setMainMenu();
		setFileMenu();
	});

	$sidebar.onshow = () => {
		const activeFile = editorManager.activeFile;
		if (activeFile) editorManager.editor.contentDOM.blur();
	};
	sdcard.watchFile(KEYBINDING_FILE, async () => {
		const conflicts = await setKeyBindings(editorManager.editor);
		if (conflicts.length) {
			const conflict = conflicts[0];
			console.warn("Ignored conflicting key bindings", conflicts);
			toast(
				`Keybinding conflict: ${conflict.key} is already used by ${conflict.shadowedBy}`,
			);
			return;
		}
		toast(strings["key bindings updated"]);
	});
	//#endregion

	notificationManager.init();
	window.log("info", "Started app and its services...");

	if (!files.length) {
		const { default: openWelcomeTab } = await import(
			/* webpackChunkName: "welcome" */ "pages/welcome"
		);
		openWelcomeTab();
	}

	// Plugins read Pro status while initializing, so let it settle first.
	await proStatusReady;

	// Restore interrupted replacements before even a theme plugin can load.
	await recoverPluginSwaps().catch(console.warn);

	// load theme plugins
	try {
		await loadPlugins(true);
	} catch (error) {
		window.log("error", "Failed to load theme plugins!");
		window.log("error", error);
		toast("Failed to load theme plugins!");
	}

	acode.setLoadingMessage("Loading folders...");
	if (Array.isArray(folders)) {
		for (const folder of folders) {
			folder.opts.listFiles = !!folder.opts.listFiles;
			openFolder(folder.url, folder.opts);
		}
	}

	if (Array.isArray(files) && files.length) {
		try {
			await restoreFiles(files);
		} catch (error) {
			window.log("error", "File loading failed!");
			window.log("error", error);
			toast("File loading failed!");
		} finally {
			// Mark restoration complete even after a partial failure so
			// switch-file persistence and queued intents are not blocked.
			sessionStorage.setItem("isfilesRestored", true);
		}
		// Process any pending intents that were queued before files were restored
		await processPendingIntents();
	} else {
		// Even when no files need to be restored, mark as restored and process pending intents
		sessionStorage.setItem("isfilesRestored", true);
		await processPendingIntents();
		onEditorUpdate(undefined, false);
	}

	acode.exec("save-state");
	initFileList();

	loadTerminalManager().then(
		(TerminalManager) => {
			TerminalManager.restorePersistedSessions().catch((error) => {
				console.error("Terminal restoration failed:", error);
			});
		},
		(error) => {
			console.error("Failed to load terminal module:", error);
		},
	);

	/**
	 *
	 * @param {MouseEvent} e
	 */
	function handleMenu(e) {
		const $target = e.target;
		const action = $target.getAttribute("action");
		const value = $target.getAttribute("value") || undefined;
		if (!action) return;

		if ($mainMenu.contains($target)) $mainMenu.hide();
		if ($fileMenu.contains($target)) $fileMenu.hide();
		acode.exec(action, value);
	}

	function onEditorUpdate(mode, saveState = true) {
		const { activeFile } = editorManager;
		if ($terminalInfo) {
			if (activeFile?.type === "terminal") {
				$header.insertBefore($terminalInfo, $header.lastChild);
			} else {
				$terminalInfo.remove();
			}
		}

		// if (!$editMenuToggler.isConnected) {
		// 	$header.insertBefore($editMenuToggler, $header.lastChild);
		// }
		if (
			activeFile &&
			activeFile.type !== "page" &&
			activeFile.type !== "terminal"
		) {
			if (!$editMenuToggler.isConnected) {
				$header.insertBefore($editMenuToggler, $header.lastChild);
			}
		} else {
			$editMenuToggler.remove();
		}

		if (mode === "switch-file") {
			if (settings.value.rememberFiles && activeFile) {
				localStorage.setItem("lastfile", activeFile.id);
			}
			if (saveState && sessionStorage.getItem("isfilesRestored") === "true") {
				acode.exec("save-state");
			}
			return;
		}

		if (saveState && sessionStorage.getItem("isfilesRestored") === "true") {
			acode.exec("save-state");
		}
	}

	async function onFileUpdate() {
		try {
			const { serverPort, previewPort } = settings.value;
			let canRun = false;
			if (serverPort !== previewPort) {
				canRun = true;
			} else {
				const { activeFile } = editorManager;
				canRun = await activeFile?.canRun();
			}

			if (canRun) {
				$header.insertBefore($runBtn, $header.lastChild);
			} else {
				$runBtn.remove();
			}
		} catch (error) {
			$runBtn.removeAttribute("run-file");
			$runBtn.remove();
		}
	}
}

function onClickApp(e) {
	let el = e.target;
	if (el instanceof HTMLAnchorElement || checkIfInsideAnchor()) {
		e.preventDefault();
		e.stopPropagation();

		system.openInBrowser(el.href);
	}

	function checkIfInsideAnchor() {
		const allAs = [...document.body.getAll("a")];

		for (const a of allAs) {
			if (a.contains(el)) {
				el = a;
				return true;
			}
		}

		return false;
	}
}

function mainPageOnShow() {
	const { editor } = editorManager;
	// TODO : Codemirror
	//editor.resize(true);
}

function createMainMenu({ top, bottom, toggler }) {
	return Contextmenu({
		right: "6px",
		top,
		bottom,
		toggler,
		transformOrigin: top ? "top right" : "bottom right",
		innerHTML: () => {
			return mustache.render($_menu, {
				...strings,
				local_execution: platform.localExecution,
				app_exit: platform.appExit,
				"running processes":
					strings["running processes"] || "Running processes",
				can_save_file: canSaveFile(window.editorManager?.activeFile),
			});
		},
	});
}

function createFileMenu({ top, bottom, toggler }) {
	const $menu = Contextmenu({
		top,
		bottom,
		toggler,
		transformOrigin: top ? "top right" : "bottom right",
		innerHTML: () => {
			const file = window.editorManager?.activeFile;

			if (!file || file.type === "page" || file.type === "terminal") {
				return "";
			}

			if (file.loading) {
				$menu.classList.add("disabled");
			} else {
				$menu.classList.remove("disabled");
			}

			const { label: encoding } = getEncoding(file.encoding);
			const isEditorFile = file.type === "editor";
			const cmEditor = window.editorManager?.editor;
			const hasSelection = !!cmEditor && !cmEditor.state.selection.main.empty;
			return mustache.render($_fileMenu, {
				...strings,
				file_id: file.id,
				toggle_pin_tab_text: file.pinned
					? strings["unpin tab"] || "Unpin tab"
					: strings["pin tab"] || "Pin tab",
				toggle_pin_tab_icon: file.pinned ? "icon pin-off" : "icon pin",
				close_tabs_to_right_text:
					strings["close tabs to right"] || "Close Right",
				close_tabs_to_left_text: strings["close tabs to left"] || "Close Left",
				close_other_tabs_text: strings["close other tabs"] || "Close Others",
				// Use CodeMirror mode stored on EditorFile (set in setMode)
				file_mode: isEditorFile ? file.currentMode || "" : "",
				file_encoding: isEditorFile ? encoding : "",
				file_read_only: !file.editable,
				file_on_disk: !!file.uri,
				android_intents: platform.androidIntents,
				file_eol: isEditorFile ? file.eol : "",
				copy_text: isEditorFile ? hasSelection : false,
				is_editor: isEditorFile,
				has_lsp_servers: isEditorFile && hasConnectedServers(),
			});
		},
	});

	return $menu;
}

function backButtonHandler() {
	if (keydownState.esc) {
		keydownState.esc = false;
		return;
	}
	actionStack.pop();
}

function menuButtonHandler() {
	const { acode } = window;
	acode?.exec("toggle-sidebar");
}

async function pauseHandler() {
	const { acode } = window;
	await window.editorManager?.flushCacheWrites?.();
	acode?.exec("save-state");
}

function resumeHandler() {
	adRewards.handleResume();
	if (!settings.value.checkFiles) return;
	checkFiles();
}

function createAceModelistCompatModule() {
	const toAceMode = (mode) => {
		const resolved = mode || getModeForPath("");
		if (!resolved) return null;
		const name = resolved.name || "text";
		const rawMode = String(resolved.mode || name);
		const modePath = rawMode.startsWith("ace/mode/")
			? rawMode
			: `ace/mode/${rawMode}`;
		return {
			...resolved,
			name,
			caption: resolved.caption || name,
			mode: modePath,
		};
	};

	return {
		get modes() {
			return getModes()
				.map((mode) => toAceMode(mode))
				.filter(Boolean);
		},
		get modesByName() {
			const source = getModesByName();
			const result = {};
			Object.keys(source).forEach((name) => {
				result[name] = toAceMode(source[name]);
			});
			return result;
		},
		getModeForPath(path) {
			return toAceMode(getModeForPath(String(path || "")));
		},
	};
}

function ensureAceCompatApi() {
	const ace = window.ace || {};
	const modelistModule = createAceModelistCompatModule();
	const originalRequire =
		typeof ace.require === "function" ? ace.require.bind(ace) : null;

	ace.require = (moduleId) => {
		if (moduleId === "ace/ext/modelist" || moduleId === "ace/ext/modelist.js") {
			return modelistModule;
		}
		return originalRequire?.(moduleId);
	};

	window.ace = ace;
}
