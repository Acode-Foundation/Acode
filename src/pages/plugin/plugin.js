import "./plugin.scss";
import fsOperation from "fileSystem";
import InstallProgress, { trackInstalls } from "components/installProgress";
import Page from "components/page";
import alert from "dialogs/alert";
import loader from "dialogs/loader";
import { addIntentHandler, removeIntentHandler } from "handlers/intent";
import purchaseListener from "handlers/purchase";
import actionStack from "lib/actionStack";
import auth, { loginEvents } from "lib/auth";
import config from "lib/config";
import customTab from "lib/customTab";
import installPlugin from "lib/installPlugin";
import isPluginInstalled from "lib/isPluginInstalled";
import platform from "lib/platform";
import {
	getInstallUsing,
	isInstallCancelled,
	onPluginInstalled,
} from "lib/pluginInstall";
import { onPurchaseChange, watchPurchase } from "lib/purchaseWatch";
import settings from "lib/settings";
import showPurchaseError from "lib/showPurchaseError";
import { isInterstitialReady, loadInterstitial } from "lib/startAd";
import uninstallPlugin, { confirmUninstall } from "lib/uninstallPlugin";
import markdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import markdownItFootnote from "markdown-it-footnote";
import MarkdownItGitHubAlerts from "markdown-it-github-alerts";
import markdownItTaskLists from "markdown-it-task-lists";
import { highlightCodeBlock, initHighlighting } from "utils/codeHighlight";
import helpers from "utils/helpers";
import loadMimeTypes from "utils/mimeTypes";
import Url from "utils/Url";
import { isVersionGreater } from "utils/version";
import view from "./plugin.view.js";

let $lastPluginPage;

/**
 * Plugin page
 * @param {string} id
 * @param {() => void} [onInstall]
 * @param {() => void} [onUninstall]
 * @param {boolean} [installOnRender]
 */
export default async function PluginInclude(
	id,
	onInstall,
	onUninstall,
	installOnRender,
) {
	if ($lastPluginPage) {
		$lastPluginPage.hide();
	}

	const $page = Page(strings["plugin"]);
	const activeInstall = getInstallUsing(id);
	const cleanups = [trackInstalls($page)];
	let installed = await isPluginInstalled(id);
	let plugin = {};
	let currentVersion = "";
	let purchased = false;
	let pending = false;
	let cancelled = false;
	let update = false;
	let isPaid = false;
	let price;
	let product;
	let purchaseToken;
	let $settingsIcon;
	let minVersionCode = -1;
	let isSupported = true;
	let unsupportedEditor;
	let refundHandlerSet = false;
	let purchaseHandlerSet = false;

	actionStack.push({
		id: "plugin",
		action: $page.hide,
	});

	$page.onhide = function () {
		actionStack.remove("plugin");
		loader.removeTitleLoader();
		cancelled = true;
		$lastPluginPage = null;
		cleanups.forEach((cleanup) => {
			try {
				cleanup();
			} catch {}
		});
	};

	cleanups.push(
		onPurchaseChange(({ productId }) => {
			if (productId !== product?.productId) return;
			refreshPurchase().then(render, console.error);
		}),
	);

	$lastPluginPage = $page;
	app.append($page);
	helpers.showAd();

	try {
		if (installed) {
			await readInstalledPlugin();
			$page.settitle(plugin.name);
			render();
		}

		await (async () => {
			try {
				loader.showTitleLoader();
				if (isValidSource(plugin.source)) {
					const remotePlugin = await fsOperation(
						config.API_BASE,
						`plugin/${id}`,
					)
						.readFile("json")
						.catch(() => null);

					if (cancelled || !remotePlugin) return;

					if (
						installed &&
						isVersionGreater(remotePlugin?.version, plugin.version)
					) {
						currentVersion = plugin.version;
						update = true;
					}

					if (remotePlugin.min_version_code) {
						minVersionCode = remotePlugin.min_version_code;
					}

					plugin = Object.assign({}, remotePlugin);
					unsupportedEditor = remotePlugin.supported_editor;
					isSupported = isPluginEditorSupported(unsupportedEditor);

					if (!Number.parseFloat(remotePlugin.price)) return;

					isPaid = remotePlugin.price > 0;
					purchased = remotePlugin.owned;
					price = `${remotePlugin.currencySymbol ?? ""}${remotePlugin.price}`;

					if (
						platform.pluginPurchases &&
						helpers.isIapAvailable() &&
						!purchased &&
						(await helpers.checkAPIStatus())
					) {
						try {
							[product] = await helpers.promisify(iap.getProducts, [
								remotePlugin.sku,
							]);
							if (product) {
								const purchase = await refreshPurchase();
								price = product.price;
								if (purchase) {
									watchPurchase({
										productId: product.productId,
										name: plugin.name,
										pluginId: id,
										purchaseToken: purchase.purchaseToken,
										pending,
									});
								}
							}
						} catch (error) {
							showPurchaseError(error);
						}
					}
				}
			} catch (error) {
				console.error(error);
			} finally {
				loader.removeTitleLoader();
			}
		})();

		if (cancelled) return;
		cleanups.push(onPluginInstalled(showInstalled));
		// An install may have started or ended while the store was asked.
		const pluginInstall = activeInstall ?? getInstallUsing(id);
		if (!plugin.id && pluginInstall?.id === id) {
			await showUntilInstalled(pluginInstall);
		} else if (isValidSource(plugin.source)) {
			installed = await isPluginInstalled(id);
			await refreshUrlPlugin();
		}
		if (cancelled) return;

		if (plugin.id) $page.settitle(plugin.name);
		render();
		if (activeInstall) showResultOf(activeInstall);

		if (installOnRender && !installed) {
			const $button = $page.get('[data-type="install"], [data-type="buy"]');
			$button?.click();
		}
	} catch (err) {
		console.error(err);
		helpers.error(err);
	} finally {
		loader.removeTitleLoader();
	}

	async function showResultOf(pluginInstall) {
		await pluginInstall.finished.catch(() => {});
		if (cancelled) return;
		installed = await isPluginInstalled(id);
		if (pluginInstall.status === "installed") update = false;
		if (!cancelled) render();
	}

	async function showInstalled(installedId) {
		if (installedId !== id) return;
		installed = true;
		update = false;
		await refreshUrlPlugin();
		if (!cancelled) render();
	}

	/**
	 * The store doesn't know the plugin, so its details come with the install.
	 * Without them there is nothing to show, so the page closes if it fails.
	 */
	async function showUntilInstalled(pluginInstall) {
		$page.settitle(pluginInstall.name);
		$page.body = (
			<div className="main" id="plugin">
				<InstallProgress id={id} />
			</div>
		);
		await pluginInstall.finished.catch(() => {});
		if (cancelled) return;
		installed = await isPluginInstalled(id);
		if (installed) await readInstalledPlugin();
		else $page.hide();
	}

	/** Shows what was installed from a URL instead of the store's details. */
	async function refreshUrlPlugin() {
		if (!installed) return;
		try {
			const { source } = await readManifest();
			if (plugin.id && isValidSource(source)) return;
			await readInstalledPlugin();
			$page.settitle(plugin.name);
		} catch (error) {
			console.error(error);
		}
	}

	function readManifest() {
		return fsOperation(PLUGIN_DIR, id, "plugin.json").readFile("json");
	}

	async function readInstalledPlugin() {
		const installedPlugin = await readManifest().catch((err) => {
			const manifest = Url.join(PLUGIN_DIR, id, "plugin.json");
			alert(`Failed to load plugin metadata: ${manifest}`);
			console.error(err);
		});
		const { author } = installedPlugin;
		const readme = Url.join(
			PLUGIN_DIR,
			id,
			installedPlugin.readme || "readme.md",
		);
		const description = await fsOperation(readme)
			.readFile("utf8")
			.catch((err) => {
				alert(`Failed to load plugin readme: ${readme}`);
				console.error(err);
				return "";
			});
		let changelogs = "";
		if (installedPlugin.changelogs) {
			const changelogPath = Url.join(
				PLUGIN_DIR,
				id,
				installedPlugin.changelogs,
			);
			const changelogExists = await fsOperation(changelogPath).exists();
			if (changelogExists) {
				changelogs = await fsOperation(changelogPath).readFile("utf8");
			}
		}

		let icon;
		const iconPath = Url.join(PLUGIN_DIR, id, installedPlugin.icon || "");
		if (installedPlugin.icon && (await fsOperation(iconPath).exists())) {
			const iconData = await fsOperation(iconPath).readFile();
			const mimeTypes = await loadMimeTypes();
			const iconMimeType =
				mimeTypes.lookup(installedPlugin.icon) || "image/png";
			icon = URL.createObjectURL(new Blob([iconData], { type: iconMimeType }));
		}
		plugin = {
			id,
			icon,
			name: installedPlugin.name,
			version: installedPlugin.version,
			author: author.name,
			author_github: author.github,
			source: installedPlugin.source,
			license: installedPlugin.license,
			keywords: installedPlugin.keywords,
			contributors: installedPlugin.contributors,
			repository: installedPlugin.repository,
			supported_editor: installedPlugin.supported_editor,
			description,
			changelogs,
		};

		unsupportedEditor = installedPlugin.supported_editor;
		isSupported = isPluginEditorSupported(unsupportedEditor);
		isPaid = installedPlugin.price > 0;
		currentVersion = "";
		minVersionCode = -1;
	}

	async function install() {
		try {
			const adLoad = loadAd();
			await installPlugin(plugin.source || id, plugin.name, purchaseToken, {
				pluginId: id,
			});
			if (onInstall) onInstall(plugin);
			if (cancelled) return;
			installed = true;
			update = false;
			render();
			await showAdAfter(adLoad);
		} catch (err) {
			// The install notification already shows the error.
			if (!isInstallCancelled(err)) window.log("error", err);
		}
	}

	async function askToUninstall() {
		if (!(await confirmUninstall(plugin.name))) return;
		for (const $button of $page.getAll(".action-buttons .btn")) {
			$button.disabled = true;
		}
		await uninstall();
	}

	async function uninstall() {
		try {
			const adLoad = loadAd();
			await uninstallPlugin(plugin.id);
			if (onUninstall) onUninstall(plugin.id);
			installed = false;
			update = false;
			render();
			await showAdAfter(adLoad);
		} catch (err) {
			console.log("Uninstall error", err);
			window.log("error", err);
			helpers.error(err);
			render();
		}
	}

	async function buy(e) {
		if (!platform.pluginPurchases) return;
		const $button = e.target;
		const oldText = $button.textContent;

		try {
			if (helpers.shouldAllowExternalPurchase()) {
				await customTab(`${config.BASE_URL}/plugin/${id}?callback=app`);
				if (!purchaseHandlerSet) {
					purchaseHandlerSet = true;
					const handler = async ({ module, action, value }) => {
						if (module === "plugin" && action === "purchased" && value === id) {
							loader.show();

							try {
								const pluginData = await fsOperation(
									config.API_BASE,
									`plugin/${id}`,
								).readFile("json");

								purchased = pluginData.owned;
								render();
							} catch (error) {
								window.log(error);
								helpers.error(error);
							}

							loader.hide();
							purchaseHandlerSet = false;
							removeIntentHandler(handler);
						}
					};
					addIntentHandler(handler);
					cleanups.push(() => removeIntentHandler(handler));
				}
				return;
			}
		} catch (error) {}

		try {
			if (!product) throw new Error("Product not found");
			const apiStatus = await helpers.checkAPIStatus();

			if (!apiStatus) {
				alert(strings.error, strings.api_error);
				return;
			}

			const [onupdate, onfail, resume] = purchaseListener(
				onpurchase,
				onerror,
				product.productId,
				{ name: plugin.name, pluginId: id },
			);
			iap.setPurchaseUpdatedListener(onupdate, onfail);
			$button.textContent = strings["loading..."];
			if (await resume()) return;
			await helpers.promisify(iap.purchase, product.productId).catch(onfail);

			async function onpurchase(purchase) {
				if (!purchase) throw new Error(strings["store purchase not found"]);
				await fetch(Url.join(config.API_BASE, "plugin/order"), {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						id: plugin.id,
						token: purchase.purchaseToken,
						package: BuildInfo.packageName,
					}),
				});
				purchaseToken = purchase.purchaseToken;
				purchased = true;
				$button.textContent = oldText;
				setPending(false);
				install();
			}

			function onerror(error) {
				showPurchaseError(error);
				$button.textContent = oldText;
				setPending(error === strings["purchase pending"]);
			}
		} catch (error) {
			window.log("error", "Failed to buy:");
			window.log("error", error);
			showPurchaseError(error);
			$button.textContent = oldText;
		}
	}

	function setPending(value) {
		if (pending === value) return;
		pending = value;
		render();
	}

	async function refund(e) {
		if (!platform.pluginPurchases) return;
		const $button = e.target;
		const oldText = $button.textContent;

		if (helpers.shouldAllowExternalPurchase()) {
			await customTab(`${config.BASE_URL}/plugin/${id}?callback=app`);

			if (!refundHandlerSet) {
				refundHandlerSet = true;
				const handler = ({ module, action, value }) => {
					if (module === "plugin" && action === "uninstall" && value === id) {
						purchased = false;

						if (installed) {
							uninstall();
						} else {
							render();
						}

						refundHandlerSet = false;
						removeIntentHandler(handler);
					}
				};

				addIntentHandler(handler);
				cleanups.push(() => removeIntentHandler(handler));
			}
			return;
		}

		try {
			if (!product) throw new Error("Product not found");
			$button.textContent = strings["loading..."];
			const res = await fetch(Url.join(config.API_BASE, "plugin/refund"), {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					id: plugin.id,
					package: BuildInfo.packageName,
					token: purchaseToken,
				}),
			});

			if (!res.ok) {
				throw new Error("Failed to fetch refund");
			}

			const { refer, refunded, error } = await res.json();
			if (refer) {
				system.openInBrowser(refer);
				return;
			}

			if (refunded) {
				toast(strings.success);
				if (installed) uninstall();
				else render();
				return;
			}

			toast(error || strings.error);
		} catch (error) {
			window.log("error", error);
			helpers.error(error);
		} finally {
			$button.textContent = oldText;
		}
	}

	async function render() {
		// An install that is still downloading may bring the details later.
		if (!plugin.id) return;
		const pluginSettings = settings.uiSettings[`plugin-${plugin.id}`];
		$page.body = view({
			...plugin,
			body: markdownIt({
				html: true,
				xhtmlOut: true,
			})
				.use(MarkdownItGitHubAlerts)
				.use(anchor, {
					slugify: (s) =>
						s
							.trim()
							.toLowerCase()
							.replace(/[^a-z0-9]+/g, "-"),
				})
				.use(markdownItTaskLists)
				.use(markdownItFootnote)
				.render(plugin.description),
			changelogs: plugin.changelogs
				? markdownIt({ html: true, xhtmlOut: true })
						.use(MarkdownItGitHubAlerts)
						.use(anchor, {
							slugify: (s) =>
								s
									.trim()
									.toLowerCase()
									.replace(/[^a-z0-9]+/g, "-"),
						})
						.use(markdownItTaskLists)
						.use(markdownItFootnote)
						.render(plugin.changelogs)
				: null,
			purchased,
			pending,
			installed,
			update,
			isPaid,
			price,
			buy,
			refund,
			install,
			uninstall: askToUninstall,
			currentVersion,
			minVersionCode,
			isSupported,
			unsupportedEditor,
			showEditorSupportWarning: !isSupported,
		});

		// Handle anchor links
		$page.body.querySelectorAll("a[href^='#']").forEach((link) => {
			const originalHref = link.getAttribute("href");
			link.setAttribute("data-href", originalHref);
			link.style.cursor = "pointer";
			// Remove default click behavior
			link.removeAttribute("href");

			// Add custom click handler
			link.addEventListener(
				"click",
				(e) => {
					e.preventDefault();
					e.stopPropagation();

					const hash = link.getAttribute("data-href") || link.textContent;
					const targetId = hash.startsWith("#") ? hash.slice(1) : hash;

					// Look for either the anchor link or a heading with matching id
					const targetElement =
						$page.body.querySelector(`[name="${targetId}"]`) ||
						$page.body.querySelector(`#${targetId}`);

					if (targetElement) {
						const headerOffset =
							document.querySelector("header")?.offsetHeight || 0;
						const elementPosition = targetElement.getBoundingClientRect().top;
						const offsetPosition = elementPosition - headerOffset;

						$page.body.scrollBy({
							top: offsetPosition,
							behavior: "smooth",
						});
					}

					return false;
				},
				{ capture: true },
			);
		});

		// Initialize theme-aware highlight styles
		initHighlighting();

		// Add copy button and syntax highlighting to code blocks
		const codeBlocks = $page.body.querySelectorAll("pre");
		codeBlocks.forEach((pre) => {
			pre.style.position = "relative";
			const copyButton = document.createElement("button");
			copyButton.className = "copy-button";
			copyButton.textContent = "Copy";

			const codeElement = pre.querySelector("code");
			if (codeElement) {
				const langMatch = codeElement.className.match(/language-(\w+)/);
				if (langMatch) {
					const lang = langMatch[1];
					const originalCode = codeElement.textContent || "";
					codeElement.classList.add("cm-highlighted");

					highlightCodeBlock(originalCode, lang).then((highlighted) => {
						if (highlighted && highlighted !== originalCode) {
							codeElement.innerHTML = highlighted;
						}
					});
				}
			}

			copyButton.addEventListener("click", async () => {
				const code = pre.querySelector("code")?.textContent || pre.textContent;
				try {
					Bridge.clipboard.copy(code);
					copyButton.textContent = "Copied!";
					setTimeout(() => {
						copyButton.textContent = "Copy";
					}, 2000);
				} catch (err) {
					copyButton.textContent = "Failed to copy";
					setTimeout(() => {
						copyButton.textContent = "Copy";
					}, 2000);
				}
			});

			pre.appendChild(copyButton);
		});

		if ($settingsIcon) {
			$settingsIcon.remove();
			$settingsIcon = null;
		}

		if (pluginSettings) {
			pluginSettings.setTitle(plugin.name);
			$settingsIcon = (
				<span
					attr-action="settings"
					className="icon settings"
					onclick={() => pluginSettings.show()}
				></span>
			);
			if (!$page.header.contains($settingsIcon)) {
				$page.header.append($settingsIcon);
			}
		}
	}

	async function loadAd() {
		// Paid plugins never show an ad afterwards.
		if (plugin.price || !helpers.canShowAds()) return;
		try {
			if (!(await isInterstitialReady())) await loadInterstitial();
		} catch (error) {
			console.warn("Failed to load plugin page ad.", error);
		}
	}

	async function showAdAfter(adLoad) {
		await adLoad;
		if (cancelled || plugin.price) return;
		await helpers.showInterstitialIfReady();
	}

	async function getPurchase(sku) {
		const purchases = await helpers.promisify(iap.getPurchases);
		const purchase = purchases.find((p) => p.productIds.includes(sku));
		return purchase;
	}

	async function refreshPurchase() {
		const purchase = await getPurchase(product.productId);
		pending = purchase?.purchaseState === iap.PURCHASE_STATE_PENDING;
		purchased = !!purchase && !pending;
		purchaseToken = purchased ? purchase.purchaseToken : undefined;
		return purchase;
	}
}

function isValidSource(source) {
	return source ? source.startsWith(Url.join(config.API_BASE, "plugin")) : true;
}

function isPluginEditorSupported(supportedEditor) {
	return (
		!supportedEditor ||
		["all", config.SUPPORTED_EDITOR].includes(supportedEditor)
	);
}
