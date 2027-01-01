/**
 * Shrinks an image by averaging blocks of pixels. Browser engines each scale
 * images in their own way, which is enough to make the same icon look like a
 * different kind of shape on iOS and Android. Colours are weighed by their
 * alpha, so transparent pixels don't darken the edges.
 * @param {ImageData} imageData
 * @param {number} factor whole number of pixels that become one, on each side
 * @returns {ImageData}
 */
export default function shrink({ data, width, height }, factor) {
	const output = new ImageData(width / factor, height / factor);
	const sums = new Float64Array(output.data.length);

	for (let y = 0; y < height; y++) {
		const rowStart = Math.floor(y / factor) * output.width;
		for (let x = 0; x < width; x++) {
			const source = (y * width + x) * 4;
			const target = (rowStart + Math.floor(x / factor)) * 4;
			const alpha = data[source + 3];
			sums[target] += data[source] * alpha;
			sums[target + 1] += data[source + 1] * alpha;
			sums[target + 2] += data[source + 2] * alpha;
			sums[target + 3] += alpha;
		}
	}

	for (let target = 0; target < sums.length; target += 4) {
		const alphaSum = sums[target + 3];
		if (!alphaSum) continue;
		output.data[target] = sums[target] / alphaSum;
		output.data[target + 1] = sums[target + 1] / alphaSum;
		output.data[target + 2] = sums[target + 2] / alphaSum;
		output.data[target + 3] = alphaSum / factor ** 2;
	}

	return output;
}
