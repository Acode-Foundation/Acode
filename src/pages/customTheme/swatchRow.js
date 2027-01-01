import { isSameColor } from "theme/contrast";

/**
 * A row of suggested colors, ending with a button to pick any other one
 * @param {object} options
 * @param {string} options.title
 * @param {(color: string) => boolean} options.isActive
 * @param {() => string} options.getColor Current color, shown first in the picker
 * @param {(color: string) => void} options.onSelect
 * @param {(value: string, title: string) => Promise<string | null>} options.pickColor
 */
export default function swatchRow({
	title,
	isActive,
	getColor,
	onSelect,
	pickColor,
}) {
	const $swatches = <div className="swatches"></div>;
	const $custom = (
		<button
			type="button"
			className="swatch custom"
			aria-label={strings["theme-editor:other-color"]}
			onclick={pickOther}
		>
			<span className="icon colorize"></span>
		</button>
	);
	const $element = (
		<section>
			<h2>{title}</h2>
			{$swatches}
		</section>
	);

	return { $element, update };

	function update(colors) {
		const $colors = colors.map(createSwatch);
		const isCustom = !$colors.some(($color) => $color.matches(".active"));
		$custom.classList.toggle("active", isCustom);
		$custom.style.setProperty("--swatch-color", getColor());
		$swatches.replaceChildren(...$colors, $custom);
	}

	function createSwatch(color) {
		const active = isActive(color);
		const $swatch = (
			<button
				type="button"
				className={`swatch ${active ? "active" : ""}`}
				aria-label={color}
				aria-pressed={active}
				onclick={() => onSelect(color)}
			></button>
		);
		$swatch.style.setProperty("--swatch-color", color);
		return $swatch;
	}

	async function pickOther() {
		const current = getColor();
		const color = await pickColor(current, title);
		if (color && !isSameColor(color, current)) onSelect(color);
	}
}
