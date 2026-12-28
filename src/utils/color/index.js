import Hex from "./hex";
import Hsl from "./hsl";
import Rgb from "./rgb";

/**@type {CanvasRenderingContext2D} */
const ctx = (<canvas></canvas>).getContext("2d", {
	willReadFrequently: true,
});

export default (/**@type {string}*/ color) => {
	return new Color(color);
};

class Color {
	rgb = new Rgb(0, 0, 0, 1);

	/**
	 * Create a color from a string
	 * @param {string} color
	 */
	constructor(color) {
		ctx.fillStyle = color;
		this.rgb = parseFill(ctx.fillStyle) ?? readPaintedFill();
	}

	darken(ratio) {
		const hsl = Hsl.fromRgb(this.rgb);
		hsl.l = Math.max(0, hsl.l - ratio * hsl.l);
		this.rgb = hsl.rgb;
		return this;
	}

	lighten(ratio) {
		const hsl = Hsl.fromRgb(this.rgb);
		hsl.l = Math.min(1, hsl.l + ratio * hsl.l);
		this.rgb = hsl.rgb;
		return this;
	}

	/**
	 * Lays another color over this one, the way CSS opacity does
	 * @param {string} color The color on top
	 * @param {number} opacity Opacity of the color on top, between 0 and 1
	 */
	blend(color, opacity) {
		const top = new Color(color).rgb;
		const { r, g, b, a } = this.rgb;
		const mix = (below, above) =>
			Math.round(below * (1 - opacity) + above * opacity);
		this.rgb = new Rgb(mix(r, top.r), mix(g, top.g), mix(b, top.b), a);
		return this;
	}

	get isDark() {
		return this.luminance < 0.5;
	}

	get isLight() {
		return this.luminance >= 0.5;
	}

	get lightness() {
		return this.hsl.l;
	}

	/**
	 * Get the luminance of the color
	 * Returns a value between 0 and 1
	 */
	get luminance() {
		let { r, g, b } = this.rgb;
		r /= 255;
		g /= 255;
		b /= 255;
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	}

	get hex() {
		return Hex.fromRgb(this.rgb);
	}

	get hsl() {
		return Hsl.fromRgb(this.rgb);
	}
}

/**
 * Canvases report sRGB fills as `#rrggbb` or `rgba(r, g, b, a)`. Reading that
 * text keeps colors working when the device fails to read pixels back.
 * @param {string} fill
 * @returns {Rgb | null} null for fills in other color spaces
 */
function parseFill(fill) {
	const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(fill);
	if (hex) {
		const [r, g, b] = hex
			.slice(1)
			.map((channel) => Number.parseInt(channel, 16));
		return new Rgb(r, g, b);
	}
	const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.e-]+)\)$/.exec(fill);
	if (!rgba) return null;
	const [r, g, b, a] = rgba.slice(1).map(Number);
	// Android reads #RRGGBBAA as #AARRGGBB, so only #00000000 stays transparent
	return a === 0 ? new Rgb(0, 0, 0, 0) : new Rgb(r, g, b, a);
}

function readPaintedFill() {
	const { canvas } = ctx;
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
	return new Rgb(r, g, b, a / 255);
}
