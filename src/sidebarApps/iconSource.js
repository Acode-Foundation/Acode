const PAINT_ATTRIBUTE = "data-icon-paint";
const URL_PATTERN =
	/url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]+))\s*\)/;
const EMPTY_CONTENT = /^(?:none|normal|(["'])\s*\1)?$/;

/**
 * Reads the image an icon's own CSS paints. Returns null when the icon has to be
 * left alone: it has no image, it draws text or a glyph in `::before`, or it
 * opted out with `--sidebar-icon: original`.
 * @param {HTMLElement} icon
 * @returns {{url: string, isMask: boolean} | null}
 */
export default function readIconSource(icon) {
	if (!icon.hasAttribute(PAINT_ATTRIBUTE)) return readStyles(icon);

	// Our own paint hides the plugin's rules. Reading an unpainted copy avoids
	// lifting it, which would restart the icon's transitions on every check.
	const probe = icon.cloneNode(false);
	probe.removeAttribute(PAINT_ATTRIBUTE);
	probe.style.visibility = "hidden";
	icon.after(probe);
	const source = readStyles(probe);
	probe.remove();
	return source;
}

/**
 * @param {HTMLElement} element
 * @returns {{url: string, isMask: boolean} | null}
 */
function readStyles(element) {
	const ownStyle = getComputedStyle(element);
	if (ownStyle.getPropertyValue("--sidebar-icon").trim() === "original") {
		return null;
	}

	const beforeStyle = getComputedStyle(element, "::before");
	if (!EMPTY_CONTENT.test(beforeStyle.content)) return null;

	const imageUrl =
		extractUrl(ownStyle.backgroundImage) ||
		extractUrl(beforeStyle.backgroundImage);
	if (imageUrl) return { url: imageUrl, isMask: false };

	const maskUrl = [
		beforeStyle.webkitMaskImage,
		beforeStyle.maskImage,
		ownStyle.webkitMaskImage,
		ownStyle.maskImage,
	]
		.map(extractUrl)
		.find(Boolean);
	return maskUrl ? { url: maskUrl, isMask: true } : null;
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
