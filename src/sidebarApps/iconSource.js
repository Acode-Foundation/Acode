const PAINT_ATTRIBUTE = "data-icon-paint";
const INLINE_IMAGE = "svg, img, canvas";
const URL_PATTERN =
	/url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)'"\s]+))\s*\)/;
const EMPTY_CONTENT = /^(?:none|normal|(["'])\s*\1)?$/;
const TEXT_PATTERN = /^(["'])((?:\\.|(?!\1).)+)\1/s;

/**
 * @typedef {{url: string, isMask: boolean}} ImageSource
 * @typedef {{text: string, style: string, family: string, transform: string}} GlyphSource
 */

/**
 * Reads what an icon's own CSS paints: an image, or a glyph in `::before`.
 * Returns null when the icon has to be left alone: it paints neither, it adds text
 * such as a badge to its image or to an icon inside it, or it opted out with
 * `--sidebar-icon: original`.
 * @param {HTMLElement} icon
 * @returns {ImageSource | GlyphSource | null}
 */
export default function readIconSource(icon) {
	const source = readOwnSource(icon);
	return source?.text && hasInnerIcon(icon) ? null : source;
}

/**
 * Tells a plugin's own icon, such as an inline SVG or a font icon, from an
 * element that only adds to it, such as a counter.
 * @param {HTMLElement} icon
 * @returns {boolean}
 */
function hasInnerIcon(icon) {
	return [...icon.querySelectorAll("*")].some(
		(element) => element.matches(INLINE_IMAGE) || readStyles(element),
	);
}

/**
 * @param {HTMLElement} icon
 * @returns {ImageSource | GlyphSource | null}
 */
function readOwnSource(icon) {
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
 * @returns {ImageSource | GlyphSource | null}
 */
function readStyles(element) {
	const ownStyle = getComputedStyle(element);
	if (ownStyle.getPropertyValue("--sidebar-icon").trim() === "original") {
		return null;
	}

	const beforeStyle = getComputedStyle(element, "::before");
	const image = readImage(ownStyle, beforeStyle);
	if (EMPTY_CONTENT.test(beforeStyle.content)) return image;
	return image ? null : readGlyph(beforeStyle);
}

/**
 * @param {CSSStyleDeclaration} ownStyle
 * @param {CSSStyleDeclaration} beforeStyle
 * @returns {ImageSource | null}
 */
function readImage(ownStyle, beforeStyle) {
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
 * @param {CSSStyleDeclaration} style
 * @returns {GlyphSource | null}
 */
function readGlyph({ content, fontStyle, fontWeight, fontFamily, transform }) {
	const text = TEXT_PATTERN.exec(content)?.[2].replace(/\\(.)/g, "$1");
	if (!text) return null;
	return {
		text,
		style: `${fontStyle} ${fontWeight}`,
		family: fontFamily,
		transform,
	};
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
