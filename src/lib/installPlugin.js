import fsOperation from "fileSystem";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import loader from "dialogs/loader";
import purchaseListener from "handlers/purchase";
import helpers from "utils/helpers";
import Url from "utils/Url";
import { isVersionGreater } from "utils/version";
import config from "./config";
import formatDownloadProgress from "./downloadProgress";
import { loadCandidate, markPluginLoaded } from "./loadPlugins";
import platform from "./platform";
import { readPluginArchive } from "./pluginManifest.mjs";
import { activateStaged, pendingSwaps, stage } from "./pluginStorage";
import {
	readState,
	takeManualControl,
	withPluginLock,
} from "./preinstall/state";
import settings from "./settings";

/**
 * Installs a plugin.
 * @param {string} id
 * @param {string} name
 * @param {string} purchaseToken
 * @param {object} [parent]
 */
export default async function installPlugin(id, name, purchaseToken, parent) {
	const isDependency = !!parent;
	const loaderDialog =
		parent?.loaderDialog ??
		loader.create(name || "Plugin", strings.installing, { timeout: 6000 });
	const depsLoaders = parent?.depsLoaders ?? [];

	const fromRegistry = !/^(https?|file|content):/.test(id);
	let pluginUrl;

	try {
		if (!(await fsOperation(PLUGIN_DIR).exists())) {
			await fsOperation(DATA_STORAGE).createDirectory("plugins");
		}
	} catch (error) {
		window.log("error", error);
	}

	if (fromRegistry) {
		const previous = await withPluginLock(id, () => {
			const state = readState(id);
			// A manual install wins the initial race. A failed update download
			// should leave the currently installed plugin untouched.
			if (state?.phase === "pending" || state?.phase === "activating")
				takeManualControl(id);
			return state;
		});
		pluginUrl = Url.join(config.API_BASE, "plugin/download/", id);
		pluginUrl += `?package=${BuildInfo.packageName}&version=${device.version}`;
		if (!previous?.receipt) pluginUrl += `&device=${device.uuid}`;
		if (purchaseToken) pluginUrl += `&token=${purchaseToken}`;
	} else {
		pluginUrl = id;
	}

	try {
		if (!isDependency) loaderDialog.show();

		let plugin;
		if (
			pluginUrl.includes(config.API_BASE) ||
			pluginUrl.startsWith("file:") ||
			pluginUrl.startsWith("content:")
		) {
			// Use fsOperation for Acode registry URL
			plugin = await fsOperation(pluginUrl).readFile(
				undefined,
				(loaded, total) => {
					loaderDialog.setMessage(formatDownloadProgress(loaded, total));
				},
			);
		} else {
			// Bridge http plugin for others
			plugin = await new Promise((resolve, reject) => {
				Bridge.http.sendRequest(
					pluginUrl,
					{
						method: "GET",
						responseType: "arraybuffer",
					},
					(response) => {
						resolve(response.data);
						loaderDialog.setMessage(`${strings.loading} 100%`);
					},
					(error) => {
						reject(error);
					},
				);
			});
		}

		if (plugin) {
			const archive = await readPluginArchive(
				plugin,
				strings["invalid plugin"],
			);
			const pluginJson = archive.plugin;
			if (fromRegistry && pluginJson.id.toLowerCase() !== id.toLowerCase())
				throw new Error(strings["invalid plugin"]);
			if (!fromRegistry) {
				pluginJson.source = pluginUrl;
				id = pluginJson.id;
			}

			if (!isDependency && pluginJson.dependencies) {
				const manifests = await resolveDepsManifest(pluginJson.dependencies);

				let titleText;
				if (manifests.length > 1) {
					titleText = "Acode wants to install the following dependencies:";
				} else {
					titleText = "Acode wants to install the following dependency:";
				}

				const shouldInstall = await confirm(
					"Installer Notice",
					titleText +
						"<br /><br />" +
						manifests.map((value) => value.name).join(", "),
					true,
				);

				if (shouldInstall) {
					for (const manifest of manifests) {
						const hasError = await resolveDep(manifest, {
							loaderDialog,
							depsLoaders,
						});
						if (hasError) throw new Error(strings.failed);
					}
				} else {
					return;
				}
			}

			const install = () =>
				withPluginLock(id, async () => {
					const skipped = await stage(id, archive, true);
					if (!isDependency && skipped.size) {
						const sample = [...skipped].slice(0, 3).join(", ");
						loaderDialog.setMessage(
							`Skipped ${skipped.size} unsafe archive entr${skipped.size === 1 ? "y" : "ies"} (e.g., ${sample})`,
						);
					}
					let started = false;
					try {
						await activateStaged(
							id,
							async () => {
								started = true;
								await loadCandidate(id, true);
								takeManualControl(id);
							},
							true,
						);
					} catch (error) {
						if (
							started &&
							!pendingSwaps.has(id) &&
							!settings.value.pluginsDisabled?.[id] &&
							(await fsOperation(PLUGIN_DIR, id).exists())
						) {
							await loadCandidate(id, false);
						}
						throw error;
					}
					await markPluginLoaded(id, true);
				});
			if (isDependency) depsLoaders.push(install);
			else {
				for (const load of depsLoaders) await load();
				await install();
			}
		}
	} finally {
		if (!isDependency) {
			loaderDialog.destroy();
		}
	}
}

/**
 * Resolves Dependencies Manifest with given ids.
 * @param {string[]} deps dependencies
 */
async function resolveDepsManifest(deps) {
	const resolved = [];
	for (const dependency of deps) {
		const remoteDependency = await fsOperation(
			config.API_BASE,
			`plugin/${dependency}`,
		)
			.readFile("json")
			.catch(() => null);

		if (!remoteDependency)
			throw new Error(`Unknown plugin dependency: ${dependency}`);

		const version = await getInstalledPluginVersion(remoteDependency.id);
		if (version && !isVersionGreater(remoteDependency?.version, version))
			continue;

		if (remoteDependency.dependencies) {
			const manifests = await resolveDepsManifest(
				remoteDependency.dependencies,
			);
			resolved.push(...manifests);
		}

		resolved.push(remoteDependency);
	}

	/**
	 *
	 * @param {string} id
	 * @returns {Promise<string>} plugin version
	 */
	async function getInstalledPluginVersion(id) {
		if (await fsOperation(PLUGIN_DIR, id).exists()) {
			const plugin = await fsOperation(PLUGIN_DIR, id, "plugin.json").readFile(
				"json",
			);
			return plugin.version;
		}
	}

	return resolved;
}

/** Resolve dependency
 * @param {object} manifest
 * @returns {Promise<boolean>} has error
 */
async function resolveDep(manifest, parent) {
	const { loaderDialog } = parent;
	let purchaseToken;
	let product;
	let isPaid = false;

	isPaid = manifest.price > 0;
	if (platform.pluginPurchases) {
		[product] = await helpers.promisify(iap.getProducts, [manifest.sku]);
		if (product) {
			const purchase = await getPurchase(product.productId);
			purchaseToken = purchase?.purchaseToken;
		}
	}

	const accountOwned = !platform.pluginPurchases && manifest.owned;
	if (isPaid && !purchaseToken && !accountOwned) {
		if (!platform.pluginPurchases)
			throw new Error(strings["product not available"]);
		if (!product) throw new Error("Product not found");
		const apiStatus = await helpers.checkAPIStatus();

		if (!apiStatus) {
			alert(strings.error, strings.api_error);
			return true;
		}

		iap.setPurchaseUpdatedListener(
			...purchaseListener(onpurchase, onerror, product.productId),
		);
		loaderDialog.setMessage(strings["loading..."]);
		await helpers.promisify(iap.purchase, product.productId);

		async function onpurchase(e) {
			const purchase = await getPurchase(product.productId);
			await fetch(Url.join(config.API_BASE, "plugin/order"), {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					id: manifest.id,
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

	loaderDialog.setMessage(
		`${strings.installing.replace("...", "")} ${manifest.name}...`,
	);
	await installPlugin(manifest.id, undefined, purchaseToken, parent);

	async function getPurchase(sku) {
		const purchases = await helpers.promisify(iap.getPurchases);
		const purchase = purchases.find((p) => p.productIds.includes(sku));
		return purchase;
	}
}
