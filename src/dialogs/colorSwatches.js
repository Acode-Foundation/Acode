import Color from "utils/color";
import { isValidColor } from "utils/color/regex";
import helpers from "utils/helpers";

const RECENT_COLORS_KEY = "__picker_recent";
const REPRESENTATION_KEY = "__picker_representation";
const LEGACY_LAST_PICKED_KEY = "__picker_last_picked";
const MAX_RECENT_COLORS = 8;

/**
 * @typedef {object} ColorSwatches
 * @property {HTMLElement} $element
 * @property {string} [lastUsed] Last confirmed color as lowercase hex
 * @property {string} [lastRepresentation] Format the last color was confirmed in
 * @property {() => void} update Syncs the selection with the current color
 * @property {(color: string, representation: string) => void} addRecent
 */

/**
 * Recently used color swatches
 * @param {object} options
 * @param {() => string} options.getColor Returns the current color as lowercase hex
 * @param {(color: string) => void} options.onSelect
 * @returns {ColorSwatches}
 */
export default function colorSwatches({ getColor, onSelect }) {
	const recentColors = getRecentColors();
	const $swatches = recentColors.map(createSwatch);
	const $element = <div className="color-swatches">{$swatches}</div>;
	$element.hidden = !$swatches.length;

	return {
		$element,
		lastUsed: recentColors[0],
		lastRepresentation:
			readValue(REPRESENTATION_KEY) ?? readValue(LEGACY_LAST_PICKED_KEY),
		update,
		addRecent,
	};

	function update() {
		const current = getColor();
		for (const $swatch of $swatches) {
			$swatch.classList.toggle("active", $swatch.dataset.color === current);
		}
	}

	function addRecent(color, representation) {
		const recent = [
			color,
			...recentColors.filter((recentColor) => recentColor !== color),
		];
		writeValue(
			RECENT_COLORS_KEY,
			JSON.stringify(recent.slice(0, MAX_RECENT_COLORS)),
		);
		writeValue(REPRESENTATION_KEY, representation);
	}

	function createSwatch(color) {
		const $swatch = (
			<button
				type="button"
				className="swatch"
				title={color}
				aria-label={color}
				onclick={() => onSelect(color)}
			></button>
		);
		$swatch.dataset.color = color;
		$swatch.style.setProperty("--swatch-color", color);
		return $swatch;
	}
}

function getRecentColors() {
	const recent = readColors(RECENT_COLORS_KEY);
	if (recent.length) return recent.slice(0, MAX_RECENT_COLORS);

	const lastPicked = readValue(LEGACY_LAST_PICKED_KEY);
	if (!isValidColor(lastPicked)) return [];
	return [Color(lastPicked).hex.toString().toLowerCase()];
}

/**
 * @param {string} key
 * @returns {string[]}
 */
function readColors(key) {
	const colors = helpers.parseJSON(readValue(key));
	if (!Array.isArray(colors)) return [];
	return colors.filter(
		(color) => typeof color === "string" && isValidColor(color),
	);
}

/**
 * @param {string} key
 * @returns {string | undefined}
 */
function readValue(key) {
	try {
		return localStorage.getItem(key) ?? undefined;
	} catch (error) {
		console.error(error);
		return undefined;
	}
}

/**
 * @param {string} key
 * @param {string} value
 */
function writeValue(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch (error) {
		console.error(error);
	}
}
