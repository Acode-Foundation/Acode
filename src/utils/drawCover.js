/**
 * Draws the middle of an image so that it fills a square.
 * @param {CanvasRenderingContext2D} context
 * @param {HTMLImageElement} image
 * @param {number} offset left and top of the square
 * @param {number} size side of the square
 */
export default function drawCover(context, image, offset, size) {
	// An SVG without a size of its own reports none
	const width = image.naturalWidth || size;
	const height = image.naturalHeight || size;
	const side = Math.min(width, height);
	context.drawImage(
		image,
		(width - side) / 2,
		(height - side) / 2,
		side,
		side,
		offset,
		offset,
		size,
		size,
	);
}
