import fitIcon, { balanceOpacity } from "utils/fitIcon";
import extractMaskAlpha from "./extractMaskAlpha";
import { copyAlpha, findBounds } from "./pixels";
import shrink from "./shrink";

const SAMPLE_SIZE = 128;
const SUPERSAMPLING = 4;
const OUTPUT_SIZE = 96;
const LOAD_TIMEOUT = 10000;

/**
 * @typedef {object} IconImage
 * @property {string} url square PNG data URL, empty if the source is blank
 * @property {boolean} isMask false if the source has no usable monochrome shape
 * and keeps its colours
 * @property {string} opacity CSS opacity that suits how solid the icon is
 */

/**
 * Crops an icon to its visible part and fits it in a square PNG, as a
 * white-on-transparent mask where possible.
 * @param {string} src
 * @param {object} [options]
 * @param {boolean} [options.alphaOnly] the image is already a mask: keep its
 * shape and ignore its colours
 * @returns {Promise<IconImage | null>} null if the image can't be read
 */
export default async function createIconImage(src, options = {}) {
	const imageData = (await readPixels(src)) || (await readPixelsViaBlob(src));
	if (!imageData) return null;

	const mask = extractMaskAlpha(imageData, options);
	if (mask) {
		return {
			url: renderFitted(toMask(mask), mask.bounds),
			isMask: true,
			opacity: balanceOpacity(mask.bounds),
		};
	}

	const bounds = findBounds(copyAlpha(imageData.data), imageData.width);
	if (!bounds) return { url: "", isMask: false, opacity: "" };
	return {
		url: renderFitted(imageData, bounds),
		isMask: false,
		opacity: balanceOpacity(bounds),
	};
}

/**
 * @param {string} src
 * @returns {Promise<ImageData | null>}
 */
async function readPixels(src) {
	try {
		const image = await loadImage(src);
		return drawToImageData(image);
	} catch (error) {
		return null;
	}
}

/**
 * Re-reads the icon through fetch so it becomes same-origin, for icons that
 * would otherwise taint the canvas.
 * @param {string} src
 * @returns {Promise<ImageData | null>}
 */
async function readPixelsViaBlob(src) {
	if (/^(data|blob):/i.test(src)) return null;

	let objectUrl = "";
	try {
		const response = await fetch(src);
		if (!response.ok) return null;
		objectUrl = URL.createObjectURL(await response.blob());
		return await readPixels(objectUrl);
	} catch (error) {
		console.error("Unable to read sidebar icon:", src, error);
		return null;
	} finally {
		if (objectUrl) URL.revokeObjectURL(objectUrl);
	}
}

/**
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(src) {
	return new Promise((resolve, reject) => {
		const image = new Image();
		const timer = setTimeout(
			() => reject(new Error(`Timed out loading icon: ${src}`)),
			LOAD_TIMEOUT,
		);

		if (isCrossOrigin(src)) image.crossOrigin = "anonymous";
		image.onload = () => {
			clearTimeout(timer);
			resolve(image);
		};
		image.onerror = () => {
			clearTimeout(timer);
			reject(new Error(`Failed to load icon: ${src}`));
		};
		image.src = src;
	});
}

/**
 * @param {HTMLImageElement} image
 * @returns {ImageData} throws if the canvas is tainted
 */
function drawToImageData(image) {
	const sourceWidth = image.naturalWidth || SAMPLE_SIZE;
	const sourceHeight = image.naturalHeight || SAMPLE_SIZE;
	const scale = SAMPLE_SIZE / Math.max(sourceWidth, sourceHeight);
	const width = Math.max(1, Math.round(sourceWidth * scale));
	const height = Math.max(1, Math.round(sourceHeight * scale));
	const drawWidth = width * SUPERSAMPLING;
	const drawHeight = height * SUPERSAMPLING;
	const context = createContext(drawWidth, drawHeight);

	context.drawImage(image, 0, 0, drawWidth, drawHeight);
	return shrink(
		context.getImageData(0, 0, drawWidth, drawHeight),
		SUPERSAMPLING,
	);
}

/**
 * @param {{alpha: Uint8ClampedArray, width: number, height: number}} mask
 * @returns {ImageData}
 */
function toMask({ alpha, width, height }) {
	const imageData = new ImageData(width, height);
	imageData.data.fill(255);
	for (let index = 0; index < alpha.length; index++) {
		imageData.data[index * 4 + 3] = alpha[index];
	}
	return imageData;
}

/**
 * @param {ImageData} imageData
 * @param {import("./pixels").Bounds} bounds
 * @returns {string}
 */
function renderFitted(imageData, { left, top, width, height }) {
	const croppedContext = createContext(width, height);
	croppedContext.putImageData(imageData, -left, -top);

	const scale = fitIcon(width, height) * OUTPUT_SIZE;
	const drawWidth = width * scale;
	const drawHeight = height * scale;
	const outputContext = createContext(OUTPUT_SIZE, OUTPUT_SIZE);
	outputContext.drawImage(
		croppedContext.canvas,
		(OUTPUT_SIZE - drawWidth) / 2,
		(OUTPUT_SIZE - drawHeight) / 2,
		drawWidth,
		drawHeight,
	);

	return outputContext.canvas.toDataURL("image/png");
}

/**
 * @param {number} width
 * @param {number} height
 * @returns {CanvasRenderingContext2D}
 */
function createContext(width, height) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return canvas.getContext("2d", { willReadFrequently: true });
}

/**
 * @param {string} src
 * @returns {boolean}
 */
function isCrossOrigin(src) {
	try {
		const url = new URL(src, location.href);
		return /^https?:$/.test(url.protocol) && url.origin !== location.origin;
	} catch (error) {
		return false;
	}
}
