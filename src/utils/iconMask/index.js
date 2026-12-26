import extractMaskAlpha from "./extractMaskAlpha";

const SAMPLE_SIZE = 128;
const OUTPUT_SIZE = 96;
const LOAD_TIMEOUT = 10000;

/**
 * Builds a tightly cropped, square, white-on-transparent PNG from any icon
 * image, for use as a CSS mask filled with the theme colour.
 * @param {string} src
 * @param {object} [options]
 * @param {boolean} [options.alphaOnly] the image is already a mask: keep its
 * shape and ignore its colours
 * @returns {Promise<string | null>} data URL, an empty string if the image has
 * no usable monochrome shape, or null if it can't be read
 */
export default async function createIconMask(src, options = {}) {
	const imageData = (await readPixels(src)) || (await readPixelsViaBlob(src));
	if (!imageData) return null;

	const mask = extractMaskAlpha(imageData, options);
	return mask ? renderMask(mask) : "";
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
	const context = createContext(width, height);

	context.drawImage(image, 0, 0, width, height);
	return context.getImageData(0, 0, width, height);
}

/**
 * @param {{alpha: Uint8ClampedArray, width: number, bounds: import("./pixels").Bounds}} mask
 * @returns {string}
 */
function renderMask({ alpha, width, bounds }) {
	const cropped = new ImageData(bounds.width, bounds.height);
	for (let y = 0; y < bounds.height; y++) {
		for (let x = 0; x < bounds.width; x++) {
			const target = (y * bounds.width + x) * 4;
			cropped.data.fill(255, target, target + 3);
			cropped.data[target + 3] =
				alpha[(bounds.top + y) * width + bounds.left + x];
		}
	}

	const croppedContext = createContext(bounds.width, bounds.height);
	croppedContext.putImageData(cropped, 0, 0);

	const scale = OUTPUT_SIZE / Math.max(bounds.width, bounds.height);
	const drawWidth = bounds.width * scale;
	const drawHeight = bounds.height * scale;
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
