const SINGULAR_EPSILON = 1e-6;

/**
 * Fits a linear colour gradient (one plane per channel, solid colours
 * included) through the given pixels, so plates with a gradient fill can be
 * told apart from the logo drawn on them.
 * @param {Uint8ClampedArray} data
 * @param {number} width
 * @param {number[]} pixels pixel indexes to fit
 * @returns {(x:number, y:number)=>number[]} plate colour at a position
 */
export default function fitPlate(data, width, pixels) {
	const sums = { n: 0, x: 0, y: 0, xx: 0, xy: 0, yy: 0 };
	const channelSums = [0, 1, 2].map(() => ({ v: 0, xv: 0, yv: 0 }));

	for (const index of pixels) {
		const x = index % width;
		const y = (index - x) / width;
		sums.n++;
		sums.x += x;
		sums.y += y;
		sums.xx += x * x;
		sums.xy += x * y;
		sums.yy += y * y;
		for (let channel = 0; channel < 3; channel++) {
			const value = data[index * 4 + channel];
			channelSums[channel].v += value;
			channelSums[channel].xv += x * value;
			channelSums[channel].yv += y * value;
		}
	}

	const planes = channelSums.map((channel) => solvePlane(sums, channel));
	return (x, y) =>
		planes.map(([base, slopeX, slopeY]) => base + slopeX * x + slopeY * y);
}

/**
 * Least-squares plane through the samples, falling back to their mean when
 * they don't span two dimensions.
 * @returns {number[]} [base, slopeX, slopeY]
 */
function solvePlane(sums, channel) {
	const matrix = [
		[sums.n, sums.x, sums.y],
		[sums.x, sums.xx, sums.xy],
		[sums.y, sums.xy, sums.yy],
	];
	const target = [channel.v, channel.xv, channel.yv];
	const determinant = determinant3(matrix);

	if (Math.abs(determinant) < SINGULAR_EPSILON * sums.n ** 3) {
		return [channel.v / sums.n, 0, 0];
	}

	return [0, 1, 2].map((column) => {
		const replaced = matrix.map((row, rowIndex) =>
			row.map((value, columnIndex) =>
				columnIndex === column ? target[rowIndex] : value,
			),
		);
		return determinant3(replaced) / determinant;
	});
}

/**
 * @param {number[][]} m
 * @returns {number}
 */
function determinant3(m) {
	return (
		m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
		m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
		m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
	);
}
