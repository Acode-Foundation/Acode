import fsOperation from "fileSystem";
import alert from "dialogs/alert";
import adRewards from "lib/adRewards";
import config from "lib/config";
import fileIcons from "lib/fileIcons";
import proPrompt from "lib/proPrompt";
import {
	isInterstitialReady,
	requestBannerForPage,
	showInterstitial,
} from "lib/startAd";
import openProPage from "pages/pro";
import { isBinaryFile } from "./binaryExtensions";
import { isPlayStoreInstall } from "./installSource";
import path from "./Path";
import Uri from "./Uri";
import Url from "./Url";

/** Opening text peaks at about this many times its size across the app and its WebView. */
const OPEN_MEMORY_FACTOR = 8;
/** Bytes. Android can report no memory to spare long before a file this small fails to open. */
const SMALL_FILE_SIZE = 5_000_000;
const MEMORY_ERROR =
	/OutOfMemoryError|allocation failed|Invalid string length/i;

export default {
	/**
	 * @deprecated This method is deprecated, use 'encodings.decode' instead.
	 * Decodes arrayBuffer to String according given encoding type
	 * @param {ArrayBuffer} arrayBuffer
	 * @param {String} [encoding='utf-8']
	 */
	decodeText(arrayBuffer, encoding = "utf-8") {
		const isJson = encoding === "json";
		if (isJson) encoding = "utf-8";

		const uint8Array = new Uint8Array(arrayBuffer);
		const result = new TextDecoder(encoding).decode(uint8Array);
		if (isJson) {
			return this.parseJSON(result);
		}
		return result;
	},
	/**
	 * Gets icon according to filename
	 * @param {string} filename
	 */
	getIconForFile(filename) {
		return fileIcons.icon({ kind: "file", name: filename });
	},
	/**
	 * Gets icon according to folder name and expansion state
	 * @param {string} name
	 * @param {{expanded?: boolean, isRoot?: boolean}} [options]
	 */
	getIconForFolder(name, options = {}) {
		return fileIcons.icon({
			kind: "folder",
			name,
			expanded: options.expanded,
			isRoot: options.isRoot,
		});
	},
	/**
	 *
	 * @param {FileEntry[]} list
	 * @param {object} fileBrowser settings
	 * @param {'both'|'file'|'folder'}
	 */
	sortDir(list, fileBrowser, mode = "both") {
		const dir = [];
		const file = [];
		const sortByName = fileBrowser.sortByName;
		const showHiddenFile = fileBrowser.showHiddenFiles;

		list.forEach((item) => {
			let hidden;

			item.name = item.name || path.basename(item.url || "");
			hidden = item.name[0] === ".";

			if (typeof item.isDirectory !== "boolean") {
				if (this.isDir(item.type)) item.isDirectory = true;
			}
			if (!item.type) item.type = item.isDirectory ? "dir" : "file";
			if (!item.url) item.url = item.url || item.uri;
			if ((hidden && showHiddenFile) || !hidden) {
				if (item.isDirectory) {
					dir.push(item);
				} else if (item.isFile) {
					file.push(item);
				}
			}
			if (item.isDirectory) {
				item.icon = this.getIconForFolder(item.name, {
					isRoot: item.isRoot,
				});
			} else {
				if (mode === "folder") {
					item.disabled = true;
				}
				item.icon = this.getIconForFile(item.name);
			}
		});

		if (sortByName) {
			dir.sort(compare);
			file.sort(compare);
		}

		return dir.concat(file);

		function compare(a, b) {
			return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
		}
	},
	/**
	 * Gets error message from error object
	 * @param {unknown} err
	 * @param  {...string} args
	 */
	errorMessage(err, ...args) {
		args.forEach((arg, i) => {
			if (/^(content|file|ftp|sftp|https?):/.test(arg)) {
				args[i] = this.getVirtualPath(arg);
			}
		});

		const extra = args.join("<br>");
		let msg;

		if (typeof err === "string" && err) {
			msg = err;
		} else if (err instanceof Error) {
			msg = err.message;
		} else {
			msg = strings["an error occurred"];
		}

		return msg + (extra ? "<br>" + extra : "");
	},
	/**
	 * Whether an error represents a native picker being dismissed by the user.
	 * Covers the `code === 0` convention and the "Operation cancelled" string
	 * Android and iOS pickers report.
	 * @param {any} err
	 * @returns {boolean}
	 */
	isCancelled(err) {
		if (!err) return false;
		if (typeof err === "object" && err.code === 0) return true;
		const message = typeof err === "string" ? err : err.message;
		return /cancel/i.test(message || "");
	},
	/**
	 * Maps common native errors (e.g. revoked SAF permissions) to a message
	 * people can act on. Returns null when the error isn't recognised.
	 * @param {string} msg
	 * @returns {string|null}
	 */
	friendlyErrorMessage(msg) {
		if (typeof msg !== "string") return null;
		if (
			/Permission Denial|ACTION_OPEN_DOCUMENT|SecurityException|EACCES/i.test(
				msg,
			)
		) {
			return strings["error-permission-revoked"];
		}
		if (/FileNotFoundException|ENOENT|No such file or directory/i.test(msg)) {
			return strings["error-not-found"];
		}
		if (/ENOSPC|No space left on device/i.test(msg)) {
			return strings["error-no-space"];
		}
		if (MEMORY_ERROR.test(msg)) {
			return strings["error-no-memory"];
		}
		if (
			/UnknownHostException|ConnectException|SocketTimeoutException|ECONNREFUSED|ETIMEDOUT/i.test(
				msg,
			)
		) {
			return strings["error-network"];
		}
		return null;
	},
	/**
	 *
	 * @param {Error} err
	 * @param  {...string} args
	 * @returns {PromiseLike<void>}
	 */
	error(err, ...args) {
		if (err?.code === 0) {
			toast(err);
			return;
		}

		let hide = null;
		const onhide = () => {
			if (hide) hide();
		};

		let msg = this.errorMessage(err, ...args);
		const base = this.errorMessage(err);
		const friendly = err?.cause ? base : this.friendlyErrorMessage(base);
		if (friendly) {
			// Keep the raw native message for bug reports, but out of the way
			const raw = document.createElement("div");
			raw.textContent = err?.cause ? this.errorMessage(err.cause) : base;
			const extra = msg.slice(base.length);
			msg = `${friendly}${extra}<details class="error-details"><summary>${strings["error details"]}</summary><code>${raw.innerHTML}</code></details>`;
		}
		alert(strings.error, msg, onhide);

		return new Promise((resolve) => {
			hide = resolve;
		});
	},
	/**
	 * Returns unique ID
	 * @returns {string}
	 */
	uuid() {
		return (
			new Date().getTime() + Number.parseInt(Math.random() * 100000000000)
		).toString(36);
	},
	/**
	 * Parses JSON string, if fails returns null
	 * @param {Object|Array} string
	 */
	parseJSON(string) {
		if (!string) return null;
		try {
			return JSON.parse(string);
		} catch (e) {
			return null;
		}
	},
	/**
	 * Mode the user chose for files with this file's extension
	 * @param {string} filename
	 */
	getAssociatedMode(filename) {
		return this.parseJSON(localStorage.modeassoc)?.[path.extname(filename)];
	},
	/**
	 * Checks whether given type is directory or not
	 * @param {'dir'|'directory'|'folder'} type
	 * @returns {Boolean}
	 */
	isDir(type) {
		return /^(dir|directory|folder)$/.test(type);
	},
	/**
	 * Checks whether given type is file or not
	 * @param {'file'|'link'} type
	 * @returns {Boolean}
	 */
	isFile(type) {
		return /^(file|link)$/.test(type);
	},
	/**
	 * Replace matching part of url to alias name by which storage is added
	 * @param {String} url
	 * @returns {String}
	 */
	getVirtualPath(url) {
		url = Url.parse(url).url;

		if (/^content:/.test(url)) {
			const primary = Uri.getPrimaryAddress(url);
			if (primary) {
				return primary;
			}
		}

		const storageList = this.parseJSON(localStorage.storageList);
		const storages = [
			...(Array.isArray(storageList) ? storageList : []),
			...getBuiltinStorages(),
		];
		let match = null;

		for (const storage of storages) {
			let storageUrl = Url.parse(storage.uri || storage.url || "").url;
			if (!storageUrl) continue;
			if (storageUrl.endsWith("/")) {
				storageUrl = storageUrl.slice(0, -1);
			}
			if (!url.startsWith(storageUrl)) continue;
			// Prefer the deepest root so a storage added inside a built-in one keeps its own name.
			if (!match || storageUrl.length > match.url.length) {
				match = { name: storage.name, url: storageUrl };
			}
		}

		return match ? match.name + url.slice(match.url.length) : url;
	},
	/**
	 * Updates uri of all active which matches the oldUrl as location
	 * of the file
	 * @param {String} oldUrl
	 * @param {String} newUrl
	 */
	updateUriOfAllActiveFiles(oldUrl, newUrl) {
		const files = editorManager.files;
		const { url } = Url.parse(oldUrl);
		const base = url.endsWith("/") ? url.slice(0, -1) : url;

		// A SAF storage root is a bare tree URI; its documents are `<tree>::<docId>`.
		// Anywhere else `::` is just part of a file or folder name.
		let isSafTreeRoot = false;
		try {
			isSafTreeRoot = Uri.parse(base).rootUri === base;
		} catch (_) {
			// not a SAF content URI
		}

		for (let file of files) {
			if (!file.uri) continue;
			const fileUrl = Url.parse(file.uri).url;
			if (!newUrl) {
				if (
					Url.isSameOrDescendant(fileUrl, base) ||
					(isSafTreeRoot && fileUrl.startsWith(`${base}::`))
				) {
					file.uri = null;
				}
				continue;
			}
			if (!Url.isSameOrDescendant(fileUrl, base)) continue;
			// Keep the file's path relative to the renamed/moved folder.
			const relative = fileUrl.slice(base.length + 1);
			file.uri = relative ? Url.join(newUrl, relative) : newUrl;
		}

		editorManager.onupdate("file-delete");
		editorManager.emit("update", "file-delete");
	},
	canShowAds() {
		return Boolean(!config.HAS_PRO && adRewards.canShowAds());
	},
	/** Shows a full-screen ad or, once in a while, the Pro page in its place. */
	async showInterstitialIfReady() {
		if (!this.canShowAds()) return false;
		if (proPrompt.isDue() && (await isInterstitialReady())) {
			openProPage({ source: "ad" }).catch(console.error);
			return true;
		}
		const shown = await showInterstitial();
		if (shown) proPrompt.recordAd();
		return shown;
	},
	/**
	 * Displays ad on the current page
	 */
	showAd() {
		if (!this.canShowAds()) return;
		if (innerHeight * devicePixelRatio <= 600) return;

		const $page = tag.getAll("wc-page:not(#root)").pop();
		if ($page) {
			requestBannerForPage($page);
		}
	},
	async toInternalUri(uri) {
		return new Promise((resolve, reject) => {
			window.resolveLocalFileSystemURL(
				uri,
				(entry) => {
					resolve(entry.toInternalURL());
				},
				reject,
			);
		});
	},
	promisify(func, ...args) {
		return new Promise((resolve, reject) => {
			func(...args, resolve, reject);
		});
	},
	async checkAPIStatus() {
		try {
			const res = await fetch(Url.join(config.API_BASE, "status"));
			return res.ok;
		} catch (error) {
			window.log("error", error);
			return false;
		}
	},
	fixFilename(name) {
		if (!name) return name;
		return name.replace(/(\r\n)+|\r+|\n+|\t+/g, "").trim();
	},
	/**
	 * Creates a debounced function that delays invoking the input function until after 'wait' milliseconds have elapsed
	 * since the last time the debounced function was invoked. Useful for implementing behavior that should only happen
	 * after the input is complete.
	 *
	 * @param {Function} func - The function to debounce.
	 * @param {number} wait - The number of milliseconds to delay.
	 * @returns {Function} The new debounced function.
	 * @example
	 * window.addEventListener('resize', debounce(myFunction, 200));
	 */
	debounce(func, wait) {
		let timeout;
		return function debounced(...args) {
			const later = () => {
				clearTimeout(timeout);
				func.apply(this, args);
			};
			clearTimeout(timeout);
			timeout = setTimeout(later, wait);
		};
	},
	defineDeprecatedProperty(obj, name, getter, setter) {
		Object.defineProperty(obj, name, {
			get: function () {
				console.warn(`Property '${name}' is deprecated.`);
				return getter.call(this);
			},
			set: function (value) {
				console.warn(`Property '${name}' is deprecated.`);
				setter.call(this, value);
			},
		});
	},
	parseHTML(html) {
		const parser = new DOMParser();
		const doc = parser.parseFromString(html, "text/html");
		const children = doc.body.children;
		if (children.length === 1) {
			return children[0];
		}
		return Array.from(children);
	},
	async createFileStructure(uri, pathString, isFile = true) {
		const parts = pathString.split("/").filter(Boolean);
		let currentUri = uri;

		// Determine if it's a special case URI
		const isSpecialCase = currentUri.includes("::");
		let baseFolder;
		const isExternalStorageUri = currentUri.includes(
			"com.android.externalstorage.documents",
		);
		const isTermuxUri = currentUri.includes("com.termux.documents");
		const isAcodeTerminalPublicSafUri = currentUri.includes(
			"com.foxdebug.acode.documents",
		);
		const [, treeSegment = ""] = currentUri.split("/tree/");
		const terminalBasePath = isAcodeTerminalPublicSafUri
			? decodeURIComponent(treeSegment.split("::")[0] || "")
			: "";
		const getTargetUri = (baseUri, name, index) => {
			if (
				!(isExternalStorageUri || isTermuxUri || isAcodeTerminalPublicSafUri)
			) {
				return Url.join(baseUri, name);
			}

			let fullUri = baseUri;
			if (isExternalStorageUri) {
				if (!isSpecialCase && index === 0) {
					fullUri += `::primary:${baseFolder}/${name}`;
				} else {
					fullUri += `/${name}`;
				}
			} else if (isTermuxUri) {
				if (!isSpecialCase && index === 0) {
					fullUri += `::/data/data/com.termux/files/home/${name}`;
				} else {
					fullUri += `/${name}`;
				}
			} else if (isAcodeTerminalPublicSafUri) {
				if (!isSpecialCase && index === 0) {
					const sanitizedBase = terminalBasePath.endsWith("/")
						? `${terminalBasePath}${name}`
						: `${terminalBasePath}/${name}`;
					fullUri += `::${sanitizedBase}`;
				} else {
					fullUri += `/${name}`;
				}
			}
			return fullUri;
		};
		const getExpectedType = (isLastPart) =>
			isLastPart && isFile ? "file" : "folder";
		const ensureEntry = async (baseUri, targetUri, name, expectedType) => {
			const entries = await fsOperation(baseUri).lsDir();
			const existingEntry = entries.find((entry) => entry.name === name);

			if (existingEntry) {
				const actualType = existingEntry.isDirectory ? "folder" : "file";
				if (actualType !== expectedType) {
					throw new Error(
						`${name} already exists as a ${actualType}, expected ${expectedType}.`,
					);
				}

				return {
					url: existingEntry.url || existingEntry.uri || targetUri,
					created: false,
					type: expectedType,
				};
			}

			const createdUrl =
				expectedType === "file"
					? await fsOperation(baseUri).createFile(name)
					: await fsOperation(baseUri).createDirectory(name);

			return {
				url: createdUrl || targetUri,
				created: true,
				type: expectedType,
			};
		};
		let firstCreatedPath = null;
		let firstCreatedParentUri = null;
		let firstCreatedType = null;
		let firstTargetUri = uri;

		if (isExternalStorageUri) {
			baseFolder = decodeURIComponent(currentUri.split("%3A")[1].split("/")[0]);
		}
		if (parts[0]) {
			firstTargetUri = getTargetUri(uri, parts[0], 0);
		}

		for (let i = 0; i < parts.length; i++) {
			const isLastElement = i === parts.length - 1;
			const name = parts[i];
			const targetUri = getTargetUri(currentUri, name, i);
			const expectedType = getExpectedType(isLastElement);
			const entry = await ensureEntry(
				currentUri,
				targetUri,
				name,
				expectedType,
			);

			if (entry.created && firstCreatedPath === null) {
				firstCreatedPath = entry.url;
				firstCreatedParentUri = currentUri;
				firstCreatedType = expectedType;
			}

			currentUri = entry.url;
		}

		return {
			uri: firstCreatedPath || firstTargetUri,
			parentUri: firstCreatedParentUri || uri,
			created: Boolean(firstCreatedPath),
			type:
				firstCreatedType || (isFile && parts.length === 1 ? "file" : "folder"),
		};
	},
	formatDownloadCount(downloadCount) {
		const units = ["", "K", "M", "B", "T"];
		let index = 0;

		while (downloadCount >= 1000 && index < units.length - 1) {
			downloadCount /= 1000;
			index++;
		}

		const countStr =
			downloadCount < 10 ? downloadCount.toFixed(2) : downloadCount.toFixed(1);
		const trimmedCountStr = countStr.replace(/\.?0+$/, "");

		return `${trimmedCountStr}${units[index]}`;
	},
	normalizeMtime(value) {
		if (value == null) return null;
		const time = value instanceof Date ? value.getTime() : Number(value);
		return Number.isFinite(time) ? time : null;
	},
	getStatMtime(stat) {
		return this.normalizeMtime(
			stat?.modifiedDate ?? stat?.lastModified ?? stat?.mtime,
		);
	},
	/**
	 * Whether an operation failed because memory ran out.
	 * @param {Error|string} error
	 * @returns {boolean}
	 */
	isMemoryError(error) {
		return MEMORY_ERROR.test(this.errorMessage(error));
	},
	/**
	 * Whether opening a file as text can use up the device's memory.
	 * Files of unknown size count as small.
	 * @param {{length?: number, size?: number}} [stat]
	 */
	isLargeFile(stat) {
		return Number(stat?.length ?? stat?.size) > SMALL_FILE_SIZE;
	},
	/**
	 * Whether the device has the memory to open a file as text.
	 * @param {{length?: number, size?: number}} [stat]
	 */
	hasMemoryToOpen(stat) {
		if (!this.isLargeFile(stat)) return true;
		const size = Number(stat.length ?? stat.size);
		return (
			window.Android?.hasDeviceMemoryFor?.(size * OPEN_MEMORY_FACTOR) ?? true
		);
	},
	isBinary(file) {
		return isBinaryFile(file);
	},

	isIapAvailable() {
		return (
			typeof iap !== "undefined" &&
			typeof iap.isIapAvailable === "function" &&
			iap.isIapAvailable()
		);
	},

	shouldAllowExternalPurchase() {
		return (
			globalThis.Bridge?.platformId !== "ios" &&
			!this.isIapAvailable() &&
			!isPlayStoreInstall()
		);
	},
};

/**
 * App-managed roots that the file browser lists but never saves to `localStorage.storageList`.
 */
function getBuiltinStorages() {
	const { dataDirectory, documentsDirectory } = globalThis.Bridge?.file ?? {};
	const storages = [];
	if (dataDirectory) {
		storages.push({ name: "Terminal Public", url: `${dataDirectory}public` });
	}
	if (documentsDirectory) {
		storages.push({ name: "Acode", url: documentsDirectory });
	}
	return storages;
}
