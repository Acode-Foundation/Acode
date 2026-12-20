import helpers from "utils/helpers";
import createIconMask from "utils/iconMask";

const MONO_CLASS = "mono-icon";
const FALLBACK_CLASS = "mono-icon-fallback";
const MASK_PROPERTY = "--mono-icon-mask";
const CACHE_KEY = "sidebarIconMasks.v1";
const CACHE_LIMIT = 48;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY = 5000;
const URL_PATTERN =
	/url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]+))\s*\)/;

/**@type {Set<HTMLElement>} */
const icons = new Set();
/**@type {WeakMap<HTMLElement, string>} */
const appliedKeys = new WeakMap();
/**@type {Map<string, Promise<string|null>>} */
const pendingMasks = new Map();
/**@type {Map<string, number>} */
const failedAttempts = new Map();
/**@type {Map<string, string>} masks of data URIs, which can't go stale */
const storedMasks = readCache();
/**@type {Map<string, string>} masks of file or web URLs, whose content can change */
const sessionMasks = new Map();
const rescan = helpers.debounce(normalizeAll, 120);
let isObserving = false;

/**
 * Makes plugin sidebar icons look like built-in ones: the image is reduced to
 * a cropped monochrome mask painted with the theme colour. Icon-font glyphs
 * are already monochrome and are left alone.
 */
export default {
	/**@param {HTMLElement} icon */
	watch(icon) {
		icons.add(icon);
		observeStyleChanges();
		normalize(icon);
	},
	/**
	 * Plugins reload in place on update, often with a new image at the same
	 * URL, so a URL's mask is dropped once no installed icon uses it.
	 * @param {HTMLElement} icon
	 */
	unwatch(icon) {
		icons.delete(icon);
		const key = appliedKeys.get(icon);
		appliedKeys.delete(icon);
		if (!key || isKeyInUse(key)) return;
		sessionMasks.delete(key);
		failedAttempts.delete(key);
	},
};

/**
 * @param {HTMLElement} icon
 */
async function normalize(icon) {
	const source = readIconSource(icon);
	if (!source) {
		if (appliedKeys.has(icon)) resetIcon(icon);
		return;
	}

	const key = `${source.isMask ? "mask" : "image"}:${source.url}`.hashCode();
	if (appliedKeys.get(icon) === key) return;
	appliedKeys.set(icon, key);

	const mask = await getMask(key, source);
	if (!icons.has(icon) || appliedKeys.get(icon) !== key) return;

	if (mask) {
		icon.style.setProperty(MASK_PROPERTY, `url("${mask}")`);
		icon.classList.add(MONO_CLASS);
		icon.classList.remove(FALLBACK_CLASS);
		return;
	}

	icon.style.removeProperty(MASK_PROPERTY);
	icon.classList.remove(MONO_CLASS);
	icon.classList.add(FALLBACK_CLASS);

	const attempts = (failedAttempts.get(key) || 0) + 1;
	failedAttempts.set(key, attempts);
	if (attempts < MAX_ATTEMPTS) {
		appliedKeys.delete(icon);
		setTimeout(rescan, RETRY_DELAY * attempts);
	}
}

function normalizeAll() {
	for (const icon of icons) {
		if (icon.isConnected) normalize(icon);
	}
}

/**
 * @param {string} key
 * @returns {boolean}
 */
function isKeyInUse(key) {
	for (const icon of icons) {
		if (appliedKeys.get(icon) === key) return true;
	}
	return false;
}

/**
 * @param {HTMLElement} icon
 */
function resetIcon(icon) {
	appliedKeys.delete(icon);
	icon.style.removeProperty(MASK_PROPERTY);
	icon.classList.remove(MONO_CLASS, FALLBACK_CLASS);
}

/**
 * Reads the image the icon's own CSS paints, with our override lifted so the
 * plugin's rules are visible.
 * @param {HTMLElement} icon
 * @returns {{url: string, isMask: boolean} | null}
 */
function readIconSource(icon) {
	const isMono = icon.classList.contains(MONO_CLASS);
	if (isMono) icon.classList.remove(MONO_CLASS);

	const ownStyle = getComputedStyle(icon);
	const beforeStyle = getComputedStyle(icon, "::before");
	const imageUrl =
		extractUrl(ownStyle.backgroundImage) ||
		extractUrl(beforeStyle.backgroundImage);
	const maskUrl = [
		beforeStyle.webkitMaskImage,
		beforeStyle.maskImage,
		ownStyle.webkitMaskImage,
		ownStyle.maskImage,
	]
		.map(extractUrl)
		.find(Boolean);

	if (isMono) icon.classList.add(MONO_CLASS);
	if (imageUrl) return { url: imageUrl, isMask: false };
	if (maskUrl) return { url: maskUrl, isMask: true };
	return null;
}

/**
 * @param {string} value computed CSS image value
 * @returns {string | null}
 */
function extractUrl(value) {
	if (!value || value === "none") return null;
	const match = URL_PATTERN.exec(value);
	if (!match) return null;
	const url = match[1] ?? match[2] ?? match[3];
	return url.replace(/\\(.)/g, "$1");
}

/**
 * @param {string} key
 * @param {{url: string, isMask: boolean}} source
 * @returns {Promise<string | null>}
 */
function getMask(key, source) {
	const stored = storedMasks.get(key);
	if (stored) {
		storedMasks.delete(key);
		storedMasks.set(key, stored);
		return Promise.resolve(stored);
	}

	const sessionMask = sessionMasks.get(key);
	if (sessionMask) return Promise.resolve(sessionMask);

	if (!pendingMasks.has(key)) {
		pendingMasks.set(key, buildMask(key, source));
	}
	return pendingMasks.get(key);
}

/**
 * @param {string} key
 * @param {{url: string, isMask: boolean}} source
 * @returns {Promise<string | null>}
 */
async function buildMask(key, { url, isMask }) {
	try {
		const mask = await createIconMask(url, { alphaOnly: isMask });
		if (!mask) return null;

		if (url.startsWith("data:")) {
			storedMasks.set(key, mask);
			writeCache();
		} else {
			sessionMasks.set(key, mask);
		}
		return mask;
	} catch (error) {
		console.error("Unable to normalize sidebar icon:", url, error);
		return null;
	} finally {
		pendingMasks.delete(key);
	}
}

/**
 * Plugins often register an app before their stylesheet or `addIcon` rule
 * lands, so icons are re-checked whenever styles change.
 */
function observeStyleChanges() {
	if (isObserving) return;
	isObserving = true;

	const observer = new MutationObserver(rescan);
	observer.observe(document.head, {
		childList: true,
		subtree: true,
		characterData: true,
	});
	observer.observe(document.body, { childList: true });
	document.addEventListener("load", onResourceLoad, true);
}

/**
 * @param {Event} event
 */
function onResourceLoad(event) {
	if (event.target instanceof HTMLLinkElement) rescan();
}

/**
 * @returns {Map<string, string>}
 */
function readCache() {
	try {
		return new Map(JSON.parse(localStorage.getItem(CACHE_KEY)) || []);
	} catch (error) {
		console.error("Unable to read sidebar icon cache:", error);
		return new Map();
	}
}

function writeCache() {
	while (storedMasks.size > CACHE_LIMIT) {
		storedMasks.delete(storedMasks.keys().next().value);
	}

	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify([...storedMasks]));
	} catch (error) {
		console.error("Unable to save sidebar icon cache:", error);
	}
}
