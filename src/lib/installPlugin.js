import fsOperation from "fileSystem";
import alert from "dialogs/alert";
import confirm from "dialogs/confirm";
import purchaseListener from "handlers/purchase";
import JSZip from "jszip";
import helpers from "utils/helpers";
import Url from "utils/Url";
import { isVersionGreater } from "utils/version";
import config from "./config";
import downloadPlugin from "./downloadPlugin";
import showInstallNotification from "./installNotification";
import InstallState from "./installState";
import isPluginInstalled from "./isPluginInstalled";
import { loadPluginWithTimeout } from "./loadPlugins";
import platform from "./platform";
import {
	lockPluginDirectory,
	waitForPluginDirectory,
} from "./pluginDirectoryLock";
import PluginInstall, {
	createCancelledError,
	getActiveInstall,
} from "./pluginInstall";

/**
 * Installs a plugin in the background. Views follow it through `pluginInstall`.
 * @param {string} id plugin id, or the URL of its archive
 * @param {string} [name]
 * @param {string} [purchaseToken]
 * @param {object} [options]
 * @param {boolean} [options.notify] show progress and the result as a notification
 * @param {string} [options.pluginId] known plugin id when installing from a URL
 * @returns {Promise<void>} rejects when the install fails or is cancelled
 */
export default function installPlugin(
	id,
	name,
	purchaseToken,
	{ notify = true, pluginId = id } = {},
) {
	const active = getActiveInstall(id) ?? getActiveInstall(pluginId);
	if (active) return active.finished;

	const install = new PluginInstall(id, name, pluginId);
	const finished = install.start(() =>
		installPackage(id, name, purchaseToken, install),
	);
	if (notify) showInstallNotification(install);
	return finished;
}

/**
 * @param {string} id
 * @param {string} name
 * @param {string} purchaseToken
 * @param {PluginInstall} install
 * @param {boolean} [isDependency] the caller holds the lock of a dependency's directory
 */
async function installPackage(
	id,
	name,
	purchaseToken,
	install,
	isDependency = false,
) {
	let pluginDir;
	let pluginUrl;
	let state;
	let isExtracting = false;
	let unlockDirectory;

	try {
		if (!(await fsOperation(PLUGIN_DIR).exists())) {
			await fsOperation(DATA_STORAGE).createDirectory("plugins");
		}
	} catch (error) {
		window.log("error", error);
	}

	if (!/^(https?|file|content):/.test(id)) {
		pluginUrl = Url.join(
			config.API_BASE,
			"plugin/download/",
			`${id}?device=${device.uuid}`,
		);
		pluginUrl += `&package=${BuildInfo.packageName}`;
		pluginUrl += `&version=${device.version}`;

		pluginDir = Url.join(PLUGIN_DIR, id);
	} else {
		pluginUrl = id;
	}

	try {
		if (/^https?:/.test(pluginUrl)) {
			install.setMessage(strings["downloading..."]);
		}

		const plugin = await downloadPlugin(
			pluginUrl,
			(loaded, total) => install.showDownloadProgress(loaded, total),
			install.signal,
			purchaseToken ? { "X-Purchase-Token": purchaseToken } : undefined,
		);
		install.throwIfCancelled();

		if (plugin) {
			install.setMessage(strings.installing);
			const zip = new JSZip();
			await zip.loadAsync(plugin);

			if (!zip.files["plugin.json"]) {
				throw new Error(strings["invalid plugin"]);
			}

			/** @type {{ dependencies: string[] }} */
			const pluginJson = JSON.parse(
				await zip.files["plugin.json"].async("text"),
			);

			if (!isDependency) {
				install.identify({
					id: pluginJson.id,
					name: name || pluginJson.name || pluginJson.id,
				});
			}

			/** patch main in manifest */
			if (!zip.files[pluginJson.main]) {
				pluginJson.main = "main.js";
			}

			/** patch icon in manifest */
			if (!zip.files[pluginJson.icon]) {
				pluginJson.icon = "icon.png";
			}

			/** patch readme in manifest */
			if (!zip.files[pluginJson.readme]) {
				pluginJson.readme = "readme.md";
			}

			if (!zip.files[pluginJson.main]) {
				throw new Error(strings["invalid plugin"]);
			}

			const manifests =
				!isDependency && pluginJson.dependencies
					? await resolveDepsManifest(pluginJson.dependencies, install)
					: [];
			install.throwIfCancelled();

			if (manifests.length) {
				const dependencies = manifests.map((value) => value.name).join(", ");
				const shouldInstall = await confirm(
					install.name,
					strings["plugin needs dependencies"].replace(
						"{plugins}",
						() => dependencies,
					),
					false,
					{ confirmText: strings.install },
				);

				if (!shouldInstall) throw createCancelledError();

				install.planDependencies(manifests.length);
				for (const manifest of manifests) {
					install.throwIfCancelled();
					const hasError = await resolveDep(manifest, install);
					if (hasError) throw new Error(strings.failed);
				}
				install.throwIfCancelled();
			}

			if (!pluginDir) {
				pluginJson.source = pluginUrl;
				id = pluginJson.id;
				pluginDir = Url.join(PLUGIN_DIR, id);
			}

			if (!isDependency) unlockDirectory = await lockPluginDirectory(id);
			install.throwIfCancelled();
			install.preventCancel();
			isExtracting = true;
			state = await InstallState.new(id);

			if (!(await fsOperation(pluginDir).exists())) {
				await fsOperation(PLUGIN_DIR).createDirectory(id);
			}

			// Track unsafe absolute entries to skip
			const ignoredUnsafeEntries = new Set();

			const files = Object.keys(zip.files).filter(
				(file) => file !== "plugin.json",
			);
			const limit = 2;

			async function processFile(file) {
				try {
					const entry = zip.files[file];

					let correctFile = file.replace(/\\/g, "/");
					const isDirEntry = entry.dir || correctFile.endsWith("/");

					if (isUnsafeAbsolutePath(file)) {
						ignoredUnsafeEntries.add(file);
						return;
					}

					correctFile = sanitizeZipPath(correctFile, isDirEntry);
					if (!correctFile) return;

					const fileUrl = Url.join(pluginDir, correctFile);

					// Handle directory entries
					if (isDirEntry) {
						await createFileRecursive(pluginDir, correctFile, true);
						return;
					}

					// Ensure parent directory exists
					const lastSlash = correctFile.lastIndexOf("/");
					if (lastSlash !== -1) {
						const parentRel = correctFile.slice(0, lastSlash + 1);
						await createFileRecursive(pluginDir, parentRel, true);
					}

					if (!state.exists(correctFile)) {
						await createFileRecursive(pluginDir, correctFile, false);
					}

					let data = await entry.async("ArrayBuffer");

					if (file === "plugin.json") {
						data = JSON.stringify(pluginJson);
					}

					if (!(await state.isUpdated(correctFile, data))) return;

					await fsOperation(fileUrl).writeFile(data);
				} catch (error) {
					console.error(`Error processing file ${file}:`, error);
				}
			}

			// Process in batches
			for (let i = 0; i < files.length; i += limit) {
				const batch = files.slice(i, i + limit);
				await Promise.allSettled(batch.map(processFile));
				install.showWriteProgress(i + batch.length, files.length);

				// Allow UI thread to breathe
				await new Promise((r) => setTimeout(r, 0));
			}
			// Until then the app treats an interrupted install as not done.
			await processFile("plugin.json");
			// Emit a non-blocking warning if any unsafe entries were skipped
			if (!isDependency && ignoredUnsafeEntries.size) {
				const sample = Array.from(ignoredUnsafeEntries).slice(0, 3).join(", ");
				install.setMessage(
					`Skipped ${ignoredUnsafeEntries.size} unsafe archive entr${
						ignoredUnsafeEntries.size === 1 ? "y" : "ies"
					} (e.g., ${sample})`,
				);
				console.warn(
					"Plugin installer: skipped unsafe absolute paths in archive:",
					Array.from(ignoredUnsafeEntries),
				);
			}

			await loadPluginWithTimeout(id, true);
			await state.save();
			await deleteRedundantFiles(pluginDir, state).catch(console.error);
		}
	} catch (err) {
		// Until extraction starts, the directory still holds the installed version.
		if (isExtracting) await removeFailedInstall(pluginDir, state);
		install.throwIfCancelled();
		console.error("plugin install error", err);
		throw err;
	} finally {
		unlockDirectory?.();
	}
}

async function removeFailedInstall(pluginDir, state) {
	try {
		if (state) await state.clear();
		if (await fsOperation(pluginDir).exists()) {
			await fsOperation(pluginDir).delete();
		}
	} catch (error) {
		console.error("Cleanup failed:", error);
	}
}

/**
 * Create directory recursively
 * @param {string} parent
 * @param {Array<string> | string} dir
 */
async function createFileRecursive(parent, dir, shouldBeDirAtEnd) {
	let wantDirEnd = !!shouldBeDirAtEnd;
	/** @type {string[]} */
	let parts;
	if (typeof dir === "string") {
		if (dir.endsWith("/")) wantDirEnd = true;
		dir = dir.replace(/\\/g, "/");
		parts = dir.split("/");
	} else {
		parts = dir;
	}
	parts = parts.filter((d) => d);
	const cd = parts.shift();
	if (!cd) return;
	const newParent = Url.join(parent, cd);

	const isLast = parts.length === 0;
	const needDir = !isLast || wantDirEnd;
	if (!(await fsOperation(newParent).exists())) {
		if (needDir) {
			try {
				await fsOperation(parent).createDirectory(cd);
			} catch (e) {
				// If another concurrent task created it, consider it fine
				if (!(await fsOperation(newParent).exists())) throw e;
			}
		} else {
			try {
				await fsOperation(parent).createFile(cd);
			} catch (e) {
				if (!(await fsOperation(newParent).exists())) throw e;
			}
		}
	}
	if (parts.length) {
		await createFileRecursive(newParent, parts, wantDirEnd);
	}
}

/**
 * Sanitize zip entry path to ensure it's relative and safe under pluginDir
 * - Normalizes separators to '/'
 * - Strips leading slashes and Windows drive prefixes (e.g., C:/)
 * - Resolves '.' and '..' segments
 * - Preserves trailing slash for directory entries
 * @param {string} p
 * @param {boolean} isDir
 * @returns {string} sanitized relative path
 */
function sanitizeZipPath(p, isDir) {
	if (!p) return "";
	let path = String(p);
	// Normalize separators
	path = path.replace(/\\/g, "/");
	// Remove URL-like scheme if present accidentally
	path = path.replace(/^[a-zA-Z]+:\/\//, "");
	// Strip leading slashes
	path = path.replace(/^\/+/, "");
	// Strip Windows drive letter, e.g., C:/
	path = path.replace(/^[A-Za-z]:\//, "");

	const parts = path.split("/");
	const stack = [];
	for (const part of parts) {
		if (!part || part === ".") continue;
		if (part === "..") {
			if (stack.length) stack.pop();
			continue;
		}
		stack.push(part);
	}
	let safe = stack.join("/");
	if (isDir && safe && !safe.endsWith("/")) safe += "/";
	return safe;
}

/**
 * Detects unsafe absolute paths in zip entries that should be ignored.
 * Treats leading '/' as absolute, Windows drive roots like 'C:/' as absolute,
 * and common Android/Linux device roots like '/data', '/root', '/system'.
 * @param {string} p
 */
function isUnsafeAbsolutePath(p) {
	if (!p) return false;
	const s = String(p);
	if (/^[A-Za-z]:[\\\/]/.test(s)) return true; // Windows drive root
	if (s.startsWith("//")) return true; // network path
	if (s.startsWith("/")) {
		return (
			s.startsWith("/data") ||
			s.startsWith("/system") ||
			s.startsWith("/vendor") ||
			s.startsWith("/storage") ||
			s.startsWith("/sdcard") ||
			s.startsWith("/root") ||
			true // any leading slash is unsafe
		);
	}
	return false;
}

/**
 * Resolves Dependencies Manifest with given ids.
 * @param {string[]} deps dependencies
 * @param {PluginInstall} install
 */
async function resolveDepsManifest(deps, install) {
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

		install.keepDependency(remoteDependency.id);
		await waitForPluginDirectory(remoteDependency.id);
		if (await isUpToDate(remoteDependency)) continue;

		if (remoteDependency.dependencies) {
			const manifests = await resolveDepsManifest(
				remoteDependency.dependencies,
				install,
			);
			resolved.push(...manifests);
		}

		resolved.push(remoteDependency);
	}

	return resolved;
}

/**
 * @param {{ id: string, version: string }} manifest latest manifest of a dependency
 * @returns {Promise<boolean>} whether the installed version is not older
 */
async function isUpToDate({ id, version }) {
	if (!(await isPluginInstalled(id))) return false;
	const installed = await fsOperation(PLUGIN_DIR, id, "plugin.json").readFile(
		"json",
	);
	return !!installed.version && !isVersionGreater(version, installed.version);
}

/** Resolve dependency
 * @param {object} manifest
 * @param {PluginInstall} install
 * @returns {Promise<boolean>} has error
 */
async function resolveDep(manifest, install) {
	let purchaseToken;
	let product;
	let isPaid = false;

	// The server groups the digits, as in "9,666.68".
	isPaid = Number.parseFloat(manifest.price) > 0;
	// Free plugins count as owned too. What is linked to the account needs no purchase on this device.
	const accountOwned = isPaid && manifest.owned;
	if (platform.pluginPurchases && !accountOwned) {
		[product] = await helpers.promisify(iap.getProducts, [manifest.sku]);
		if (product) {
			const purchase = await getPurchase(product.productId);
			purchaseToken = purchase?.purchaseToken;
		}
	}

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
			...purchaseListener(onpurchase, onerror, product.productId, {
				name: manifest.name,
				pluginId: manifest.id,
			}),
		);
		install.setMessage(strings["loading..."]);
		await helpers.promisify(iap.purchase, product.productId);

		async function onpurchase(received) {
			const purchase = received ?? (await getPurchase(product.productId));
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

	install.setMessage(strings.installing);
	const unlockDirectory = await lockPluginDirectory(manifest.id);
	try {
		install.throwIfCancelled();
		// Another install may have needed the same dependency.
		if (await isUpToDate(manifest)) return false;
		install.startDependency(manifest);
		await installPackage(
			manifest.id,
			manifest.name,
			purchaseToken,
			install,
			true,
		);
		install.allowCancel();
		install.finishDependency();
	} finally {
		unlockDirectory();
	}

	async function getPurchase(sku) {
		const purchases = await helpers.promisify(iap.getPurchases);
		const purchase = purchases.find((p) => p.productIds.includes(sku));
		return purchase;
	}
}

/**
 *
 * @param {string} dir
 * @param {Array<string>} files
 */
async function listFileRecursive(dir, files) {
	for (const child of await fsOperation(dir).lsDir()) {
		const fileUrl = Url.join(dir, child.name);
		if (child.isDirectory) {
			await listFileRecursive(fileUrl, files);
		} else {
			files.push(fileUrl);
		}
	}
}

/**
 *
 * @param {Record<string, boolean>} files
 */
async function deleteRedundantFiles(pluginDir, state) {
	/** @type {string[]} */
	let files = [];
	await listFileRecursive(pluginDir, files);

	for (const file of files) {
		if (!state.exists(file.replace(`${pluginDir}/`, ""))) {
			await fsOperation(file).delete();
		}
	}
}
