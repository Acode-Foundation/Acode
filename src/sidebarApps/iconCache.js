const CACHE_KEY = "sidebarIcons.v1";
const CACHE_LIMIT = 48;

/**
 * @returns {Map<string, import("utils/iconMask").IconImage>}
 */
export function readCache() {
	try {
		return new Map(JSON.parse(localStorage.getItem(CACHE_KEY)) || []);
	} catch (error) {
		console.error("Unable to read sidebar icon cache:", error);
		return new Map();
	}
}

/**
 * @param {Map<string, import("utils/iconMask").IconImage>} images
 */
export function writeCache(images) {
	while (images.size > CACHE_LIMIT) {
		images.delete(images.keys().next().value);
	}

	try {
		localStorage.setItem(CACHE_KEY, JSON.stringify([...images]));
	} catch (error) {
		console.error("Unable to save sidebar icon cache:", error);
	}
}
