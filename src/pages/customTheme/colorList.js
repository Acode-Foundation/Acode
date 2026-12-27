import { fixUnreadableColors, getUnreadableColors } from "theme/contrast";
import colorGroups, { getColorLabel } from "./colorGroups";

/**
 * Every color of the theme, grouped by where it is used
 * @param {object} options
 * @param {import("./themeDraft").default} options.draft
 * @param {(key: string) => void} options.onPick
 */
export default function colorList({ draft, onPick }) {
	const rows = new Map();
	const $warningText = <span></span>;
	const $warning = (
		<div className="readability">
			<span className="icon warningreport_problem"></span>
			{$warningText}
			<button type="button" onclick={() => draft.edit(fixUnreadableColors)}>
				{strings["theme-editor:fix"]}
			</button>
		</div>
	);
	const $element = (
		<div className="theme-controls scroll">
			{$warning}
			{colorGroups.map(createGroup)}
		</div>
	);

	return { $element, update };

	function update() {
		const { theme } = draft;
		const unreadable = getUnreadableColors(theme);
		$warning.hidden = !unreadable.length;
		$warningText.textContent = strings["theme-editor:hard-to-read"].replace(
			"{count}",
			unreadable.length,
		);
		for (const [key, { $row, $value }] of rows) {
			$row.style.setProperty("--swatch-color", theme[key]);
			$row.classList.toggle("unreadable", unreadable.includes(key));
			$value.textContent = theme[key];
		}
	}

	function createGroup({ id, colors }) {
		return (
			<section>
				<h2>{strings[`theme-editor:group-${id}`]}</h2>
				{colors.map(createRow)}
			</section>
		);
	}

	function createRow(key) {
		const $value = <span className="value"></span>;
		const $row = (
			<button type="button" className="color-row" onclick={() => onPick(key)}>
				<span className="swatch"></span>
				<span className="label">{getColorLabel(key)}</span>
				<span className="icon warningreport_problem"></span>
				{$value}
			</button>
		);
		rows.set(key, { $row, $value });
		return $row;
	}
}
