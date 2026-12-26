import settingsPage from "components/settingsPage";
import toast from "components/toast";
import confirm from "dialogs/confirm";
import loader from "dialogs/loader";
import actionStack from "lib/actionStack";
import { APP_ICONS } from "lib/appIcons";
import config from "lib/config";
import openFile from "lib/openFile";
import platform from "lib/platform";
import { bindPrivacyChoices } from "lib/privacyChoicesController.mjs";
import { requestProPurchase, restorePurchases } from "lib/removeAds";
import appSettings from "lib/settings";
import settings from "lib/settings";
import { showPrivacyOptions, subscribePrivacyState } from "lib/startAd";
import appIconSetting, { preloadAppIconSetting } from "pages/appIconSetting";
import Changelog from "pages/changelog/changelog";
import plugins from "pages/plugins";
import Sponsors from "pages/sponsors";
import themeSetting from "pages/themeSetting";
import helpers from "utils/helpers";
import About from "../pages/about";
import otherSettings from "./appSettings";
import backupRestore from "./backupRestore";
import editorSettings from "./editorSettings";
import filesSettings from "./filesSettings";
import formatterSettings from "./formatterSettings";
import lspSettings from "./lspSettings";
import previewSettings from "./previewSettings";
import scrollSettings from "./scrollSettings";
import searchSettings from "./searchSettings";
import syncSettings from "./syncSettings";
import terminalSettings from "./terminalSettings";

export default function mainSettings() {
	preloadAppIconSetting();
	const title = strings.settings.capitalize();
	const categories = {
		core: strings["settings-category-core"],
		customization:
			strings["settings-category-customization"] || "Customization",
		tools: strings["settings-category-tools"] || "Tools",
		maintenance: strings["settings-category-maintenance"],
		aboutAcode: strings["settings-category-about-acode"],
		supportAcode: strings["settings-category-support-acode"],
	};
	const items = [
		{
			key: "app-settings",
			text: strings["app settings"],
			icon: "tune",
			info: strings["settings-info-main-app-settings"],
			category: categories.core,
			chevron: true,
		},
		{
			key: "editor-settings",
			text: strings["editor settings"],
			icon: "text_format",
			info: strings["settings-info-main-editor-settings"],
			category: categories.core,
			chevron: true,
		},
		{
			key: "terminal-settings",
			text: `${strings["terminal settings"]}`,
			icon: "terminal",
			info: strings["settings-info-main-terminal-settings"],
			category: categories.core,
			chevron: true,
		},
		{
			key: "preview-settings",
			text: strings["preview settings"],
			icon: "public",
			info: strings["settings-info-main-preview-settings"],
			category: categories.core,
			chevron: true,
		},
		{
			key: "theme",
			text: strings.theme,
			icon: "color_lenspalette",
			info: strings["settings-info-main-theme"],
			category: categories.customization,
			chevron: true,
		},
		{
			key: "appIcon",
			text: strings["app icon"] || "App icon",
			image: getAppIconImage(),
			info:
				strings["settings-info-app-icon"] ||
				"Choose the app icon displayed on your device.",
			category: categories.customization,
			chevron: true,
		},
		{
			key: "formatter",
			text: strings.formatter,
			icon: "spellcheck",
			info: strings["settings-info-main-formatter"],
			category: categories.tools,
			chevron: true,
		},
		{
			key: "plugins",
			text: strings["plugins"],
			icon: "extension",
			info: strings["settings-info-main-plugins"],
			category: categories.tools,
			chevron: true,
		},
		{
			key: "lsp-settings",
			text:
				strings?.lsp_settings ||
				strings["language servers"] ||
				"Language servers",
			icon: "zap",
			info: strings["settings-info-main-lsp-settings"],
			category: categories.tools,
			chevron: true,
		},
		{
			key: "sync-settings",
			text: strings["settings sync"],
			icon: "cloud_uploadbackup",
			info: strings["settings-info-main-sync-settings"],
			category: categories.maintenance,
			chevron: true,
		},
		{
			key: "backup-restore",
			text: `${strings.backup.capitalize()} & ${strings.restore.capitalize()}`,
			icon: "cached",
			info: strings["settings-info-main-backup-restore"],
			category: categories.maintenance,
			chevron: true,
		},
		{
			key: "editSettings",
			text: `${strings["edit"]} settings.json`,
			icon: "edit",
			info: strings["settings-info-main-edit-settings"],
			category: categories.maintenance,
			chevron: true,
		},
		{
			key: "reset",
			text: strings["restore default settings"],
			icon: "historyrestore",
			info: strings["settings-info-main-reset"],
			category: categories.maintenance,
			chevron: true,
		},
		{
			key: "about",
			text: strings.about,
			icon: "info",
			info: `Version ${BuildInfo.version}`,
			category: categories.aboutAcode,
			chevron: true,
		},
		{
			key: "sponsors",
			text: strings.sponsor,
			icon: "favorite",
			info: strings["settings-info-main-sponsors"],
			category: categories.aboutAcode,
			chevron: true,
		},
		{
			key: "changeLog",
			text: `${strings["changelog"]}`,
			icon: "update",
			info: strings["settings-info-main-changelog"],
			category: categories.aboutAcode,
			chevron: true,
		},
	];

	if (!config.HAS_PRO) {
		const aboutIndex = items.findIndex((item) => item.key === "about");
		items.splice(aboutIndex, 0, {
			key: "privacyChoices",
			text: strings["privacy choices"] || "Privacy choices",
			icon: "tune",
			info:
				strings["settings-info-main-privacy-choices"] ||
				"Manage your advertising privacy choices.",
			category: categories.aboutAcode,
			chevron: true,
			hidden: true,
		});
	}

	if (!config.HAS_PRO) {
		const purchaseWarning =
			strings[
				platform.isIOS
					? "iap-pro-purchase-warning-ios"
					: "iap-pro-purchase-warning"
			];

		items.push({
			key: "removeads",
			text: strings["remove ads"],
			icon: "block",
			info: `${strings["settings-info-main-remove-ads"]}${!helpers.shouldAllowExternalPurchase() ? ` ${purchaseWarning}` : ""}`,
			category: categories.supportAcode,
			chevron: true,
		});
	}

	if (platform.isIOS) {
		items.push({
			key: "restorePurchases",
			text: strings["restore purchases"] || "Restore purchases",
			icon: "cached",
			category: categories.supportAcode,
			chevron: true,
		});
	}

	// Add promotion items from cached data
	const cachedPromotions = helpers.parseJSON(
		localStorage.getItem("cached_promotions"),
	);
	if (Array.isArray(cachedPromotions) && cachedPromotions.length) {
		categories.promotions = strings["settings-category-discover-apps"];
		cachedPromotions.forEach((promo) => {
			if (!promo.url || !promo.label || !/^https?:\/\//.test(promo.url)) return;
			items.push({
				key: `promo-${encodeURIComponent(promo.url)}`,
				text: promo.label,
				image: typeof promo.icon === "string" ? promo.icon : null,
				info: typeof promo.link_text === "string" ? promo.link_text : "",
				link: promo.url,
				category: categories.promotions,
			});
		});
	}

	/**
	 * Callback for settings page for handling click event
	 * @this {HTMLElement}
	 * @param {string} key
	 */
	async function callback(key) {
		switch (key) {
			case "app-settings":
			case "backup-restore":
			case "editor-settings":
			case "preview-settings":
			case "sync-settings":
			case "terminal-settings":
			case "lsp-settings":
				appSettings.uiSettings[key].show();
				break;

			case "theme":
				themeSetting();
				break;

			case "appIcon":
				return appIconSetting();

			case "about":
				About();
				break;

			case "sponsors":
				Sponsors();
				break;

			case "privacyChoices":
				loader.create(
					strings["privacy choices"] || "Privacy Choices",
					strings["loading..."] || "Loading...",
				);
				try {
					await showPrivacyOptions();
				} catch (error) {
					console.warn("Unable to open AdMob Privacy Choices:", error);
					helpers.error(
						"Unable to open Privacy Choices. Check your connection and try again.",
					);
				} finally {
					loader.destroy();
				}
				break;

			case "plugins":
				plugins();
				break;

			case "formatter":
				formatterSettings();
				break;

			case "editSettings": {
				actionStack.pop();
				openFile(settings.settingsFile);
				break;
			}

			case "reset":
				const confirmation = await confirm(
					strings.warning,
					strings["restore default settings"],
				);
				if (confirmation) {
					await appSettings.reset();
					location.reload();
				}
				break;

			case "removeads":
				try {
					if (await requestProPurchase()) this.remove();
				} catch (error) {
					helpers.error(error);
				}
				break;

			case "restorePurchases":
				loader.create(
					strings["restore purchases"] || "Restore purchases",
					strings["loading..."],
				);
				try {
					const purchases = await restorePurchases();
					if (config.HAS_PRO) page.setItemVisibility("removeads", false);
					toast(
						purchases.length
							? strings["purchases restored"] || "Purchases restored"
							: strings["no purchases to restore"] || "No purchases to restore",
					);
				} catch (error) {
					helpers.error(error);
				} finally {
					loader.destroy();
				}
				break;

			case "changeLog":
				Changelog();
				break;

			default:
				break;
		}
	}

	const page = settingsPage(title, items, callback, undefined, {
		preserveOrder: true,
		pageClassName: "main-settings-page",
		listClassName: "main-settings-list",
	});
	const $appIcon = page
		.getListElement()
		.querySelector('[data-key="appIcon"] > .icon img');
	const updateAppIcon = () => {
		$appIcon.src = getAppIconImage();
	};
	appSettings.on("update:appIcon", updateAppIcon);
	page.onClose(() => appSettings.off("update:appIcon", updateAppIcon));
	if (!config.HAS_PRO) {
		bindPrivacyChoices({
			page,
			subscribe: subscribePrivacyState,
		});
	}
	page.show();

	const lazyPages = {
		"app-settings": otherSettings,
		"file-settings": filesSettings,
		"backup-restore": backupRestore,
		"editor-settings": editorSettings,
		"scroll-settings": scrollSettings,
		"search-settings": searchSettings,
		"sync-settings": syncSettings,
		"preview-settings": previewSettings,
		"terminal-settings": terminalSettings,
		"lsp-settings": lspSettings,
	};

	const sessionKeys = ["main-settings", ...Object.keys(lazyPages)];
	const previousEntries = Object.fromEntries(
		sessionKeys.map((key) => [
			key,
			Object.getOwnPropertyDescriptor(appSettings.uiSettings, key),
		]),
	);
	const instantiated = {};
	const getters = {};
	// Closed pages must leave uiSettings: the united settings search reads it
	// from pages opened outside Settings, and a Settings page opened beneath
	// this one needs its own entries back.
	page.onClose(() => {
		appSettings.off("reload", refreshSubPages);
		for (const subPage of Object.values(instantiated)) {
			subPage?.dispose?.();
		}
		for (const key of sessionKeys) {
			if (!isOwnEntry(key)) continue;
			delete appSettings.uiSettings[key];
			if (previousEntries[key]) {
				Object.defineProperty(
					appSettings.uiSettings,
					key,
					previousEntries[key],
				);
			}
		}
	});

	appSettings.uiSettings["main-settings"] = page;
	for (const key of Object.keys(lazyPages)) defineLazyPage(key);
	appSettings.on("reload", refreshSubPages);

	function defineLazyPage(key) {
		delete appSettings.uiSettings[key];
		getters[key] = () => {
			if (!(key in instantiated)) {
				instantiated[key] = lazyPages[key]();
				Object.defineProperty(appSettings.uiSettings, key, {
					value: instantiated[key],
					writable: true,
					configurable: true,
					enumerable: true,
				});
			}
			return instantiated[key];
		};
		Object.defineProperty(appSettings.uiSettings, key, {
			get: getters[key],
			set(val) {
				instantiated[key] = val;
				Object.defineProperty(appSettings.uiSettings, key, {
					value: val,
					writable: true,
					configurable: true,
					enumerable: true,
				});
			},
			configurable: true,
			enumerable: false,
		});
	}

	/** Sub-pages read the settings only when they are built. */
	function refreshSubPages() {
		for (const [key, subPage] of Object.entries(instantiated)) {
			// The sync page follows the sync, and some pages rebuild themselves.
			if (key === "sync-settings" || !subPage?.takeValues) continue;
			if (!isOwnEntry(key)) continue;
			if (subPage.isOpen) {
				const newerPage = lazyPages[key]();
				subPage.takeValues(newerPage);
				newerPage.dispose?.();
				continue;
			}
			subPage.dispose?.();
			delete instantiated[key];
			defineLazyPage(key);
		}
	}

	function isOwnEntry(key) {
		const entry = Object.getOwnPropertyDescriptor(appSettings.uiSettings, key);
		if (!entry) return false;
		if (key === "main-settings") return entry.value === page;
		return (
			entry.get === getters[key] ||
			(key in instantiated && entry.value === instantiated[key])
		);
	}
}

function getAppIconImage() {
	return (
		APP_ICONS.find(({ id }) => id === appSettings.value.appIcon) || APP_ICONS[0]
	).image;
}
