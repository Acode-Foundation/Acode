const LOAD_TIMEOUT = 10000;

/**
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
export default function loadImage(src) {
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
