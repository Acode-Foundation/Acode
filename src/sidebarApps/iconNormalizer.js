import helpers from "utils/helpers";
import createIconImage from "utils/iconMask";
import measureGlyph, { forgetMeasurements } from "./glyphFit";
import { readCache, writeCache } from "./iconCache";
import readIconSource from "./iconSource";

const IMAGE_PROPERTY = "--icon-image";
const OPACITY_PROPERTY = "--icon-opacity";
const MAX_ATTEMPTS = 3;
const RETRY_DELAY = 5000;

/**@type {Set<HTMLElement>} */
const icons = new Set();
/**@type {WeakMap<HTMLElement, string>} */
const appliedKeys = new WeakMap();
/**@typedef {import("utils/iconMask").IconImage} IconImage */
/**@type {Map<string, Promise<IconImage|null>>} */
const pendingImages = new Map();
/**@type {Map<string, number>} */
const failedAttempts = new Map();
/**@type {Map<string, IconImage>} images of data URIs, which can't go stale */
const storedImages = readCache();
/**@type {Map<string, IconImage>} images of file or web URLs, whose content can change */
const sessionImages = new Map();
const rescan = helpers.debounce(normalizeAll, 120);
const iconObserver = new MutationObserver(rescan);
let isObserving = false;

/**
 * Makes all sidebar icons, built-in or from plugins, look alike. Each one is
 * measured by its visible part and drawn at the same size. Images are also
 * reduced to a monochrome mask painted with the theme colour. Icons that opt out
 * with `--sidebar-icon: original` are left alone.
 */
export default {
	/**@param {HTMLElement} icon */
	watch(icon) {
		icons.add(icon);
		observeStyleChanges();
		iconObserver.observe(icon, { attributeFilter: ["class", "style"] });
		normalize(icon);
	},
	/**
	 * Plugins reload in place on update, often with a new image at the same
	 * URL, so a URL's image is dropped once no installed icon uses it.
	 * @param {HTMLElement} icon
	 */
	unwatch(icon) {
		icons.delete(icon);
		const key = appliedKeys.get(icon);
		appliedKeys.delete(icon);
		if (!key || isKeyInUse(key)) return;
		sessionImages.delete(key);
		failedAttempts.delete(key);
	},
};

/**
 * @param {HTMLElement} icon
 */
async function normalize(icon) {
	const source = readIconSource(icon);
	if (!source) {
		if (appliedKeys.has(icon) || icon.dataset.iconPaint) resetIcon(icon);
		return;
	}

	if (source.text) {
		await normalizeGlyph(icon, source);
		return;
	}

	const key = `${source.isMask ? "mask" : "image"}:${source.url}`.hashCode();
	if (appliedKeys.get(icon) === key && !hasLostImage(icon)) return;
	appliedKeys.set(icon, key);

	const image = await getImage(key, source);
	if (!icons.has(icon) || appliedKeys.get(icon) !== key) return;

	if (image?.url) {
		icon.style.setProperty(IMAGE_PROPERTY, `url("${image.url}")`);
		icon.style.setProperty(OPACITY_PROPERTY, image.opacity);
		icon.dataset.iconPaint = image.isMask ? "mask" : "picture";
		return;
	}

	icon.style.removeProperty(IMAGE_PROPERTY);
	icon.style.removeProperty(OPACITY_PROPERTY);
	icon.dataset.iconPaint = "unmeasured";
	if (image) return;

	const attempts = (failedAttempts.get(key) || 0) + 1;
	failedAttempts.set(key, attempts);
	if (attempts < MAX_ATTEMPTS) {
		appliedKeys.delete(icon);
		setTimeout(rescan, RETRY_DELAY * attempts);
	}
}

/**
 * Always asks for the measurement, because the glyph's font may have loaded since.
 * @param {HTMLElement} icon
 * @param {import("./iconSource").GlyphSource} source
 */
async function normalizeGlyph(icon, source) {
	const key = `glyph:${source.style} ${source.family}:${source.text}`;
	appliedKeys.set(icon, key);

	try {
		const properties = await measureGlyph(source);
		if (!icons.has(icon) || appliedKeys.get(icon) !== key) return;
		if (!properties) {
			resetIcon(icon);
			return;
		}

		for (const [name, value] of Object.entries(properties)) {
			// Writing an unchanged value would wake the observer again, forever
			if (icon.style.getPropertyValue(name) === value) continue;
			icon.style.setProperty(name, value);
		}
		icon.dataset.iconPaint = "glyph";
	} catch (error) {
		console.error("Unable to measure sidebar icon:", source.family, error);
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
	icon.style.removeProperty(IMAGE_PROPERTY);
	icon.style.removeProperty(OPACITY_PROPERTY);
	delete icon.dataset.iconPaint;
}

/**
 * A plugin that rewrites the icon's whole `style` attribute drops our image too.
 * @param {HTMLElement} icon
 * @returns {boolean}
 */
function hasLostImage(icon) {
	return (
		["mask", "picture"].includes(icon.dataset.iconPaint) &&
		!icon.style.getPropertyValue(IMAGE_PROPERTY)
	);
}

/**
 * @param {string} key
 * @param {{url: string, isMask: boolean}} source
 * @returns {Promise<IconImage | null>} see `createIconImage`
 */
function getImage(key, source) {
	const stored = storedImages.get(key);
	if (stored !== undefined) {
		storedImages.delete(key);
		storedImages.set(key, stored);
		return Promise.resolve(stored);
	}

	const sessionImage = sessionImages.get(key);
	if (sessionImage !== undefined) return Promise.resolve(sessionImage);

	if (!pendingImages.has(key)) {
		pendingImages.set(key, buildImage(key, source));
	}
	return pendingImages.get(key);
}

/**
 * @param {string} key
 * @param {{url: string, isMask: boolean}} source
 * @returns {Promise<IconImage | null>}
 */
async function buildImage(key, { url, isMask }) {
	try {
		const image = await createIconImage(url, { alphaOnly: isMask });
		if (image === null) return null;

		if (url.startsWith("data:")) {
			storedImages.set(key, image);
			writeCache(storedImages);
		} else {
			sessionImages.set(key, image);
		}
		return image;
	} catch (error) {
		console.error("Unable to normalize sidebar icon:", url, error);
		return null;
	} finally {
		pendingImages.delete(key);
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
	new MutationObserver(onBodyChange).observe(document.body, {
		childList: true,
	});
	document.addEventListener("load", onResourceLoad, true);
	document.fonts?.addEventListener("loadingdone", onFontsLoad);
}

/**
 * The sidebar is only in the document while it is open, so its icons can't be
 * measured before that. Waiting for the debounce would show them resizing.
 */
function onBodyChange() {
	for (const icon of icons) {
		if (icon.isConnected && !icon.dataset.iconPaint) normalize(icon);
	}
	rescan();
}

function onFontsLoad() {
	forgetMeasurements();
	rescan();
}

/**
 * @param {Event} event
 */
function onResourceLoad(event) {
	if (event.target instanceof HTMLLinkElement) rescan();
}
