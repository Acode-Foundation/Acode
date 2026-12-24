/**
 * Formats a Pickr color in the selected representation, omitting alpha when
 * its 8-bit channel is opaque
 * @param {Pickr.HSVaColor} hsva
 * @param {string} representation
 * @returns {string}
 */
export default function formatColor(hsva, representation) {
	const alphaChannel = Math.round(hsva.a * 255);

	if (representation.startsWith("HEX")) {
		const [red, green, blue] = hsva.toHEXA();
		const alpha =
			alphaChannel < 255 ? alphaChannel.toString(16).padStart(2, "0") : "";
		return `#${red}${green}${blue}${alpha}`.toLowerCase();
	}

	const isHsl = representation.startsWith("HSL");
	const unit = isHsl ? "%" : "";
	const name = isHsl ? "hsl" : "rgb";
	const [first, second, third] = isHsl
		? hsva.toHSLA().map((value) => Number(value.toFixed(1)))
		: hsva.toRGBA().map(Math.round);
	const channels = `${first}, ${second}${unit}, ${third}${unit}`;

	if (alphaChannel >= 255) return `${name}(${channels})`;
	return `${name}a(${channels}, ${formatAlpha(alphaChannel)})`;
}

/**
 * Two decimals unless that would change the 8-bit channel, so faint colors
 * such as #ff000001 don't collapse to fully transparent
 * @param {number} channel
 * @returns {number}
 */
function formatAlpha(channel) {
	const alpha = channel / 255;
	const rounded = Number(alpha.toFixed(2));
	if (Math.round(rounded * 255) === channel) return rounded;
	return Number(alpha.toFixed(3));
}
