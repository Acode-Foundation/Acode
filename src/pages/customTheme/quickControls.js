import Checkbox from "components/checkbox";
import { isSameColor } from "theme/contrast";
import {
	applyAccent,
	applyBackground,
	applyMode,
	applyRandomColors,
	getBackground,
	hasBackground,
	hasTintedBars,
	setTintedBars,
} from "theme/palette";
import { getSizeLimits } from "theme/themeCode";
import swatchRow from "./swatchRow";
import themeStrip from "./themeStrip";

const ACCENTS = [
	"#3b82f6",
	"#06b6d4",
	"#10b981",
	"#f59e0b",
	"#ef4444",
	"#ec4899",
	"#a855f7",
];
const BACKGROUNDS = {
	dark: ["#181a1d", "#000000", "#0f172a", "#10201b", "#1f1814", "#1e1628"],
	light: ["#ffffff", "#f3f4f6", "#eef4fd", "#eef7f1", "#fbf4e8", "#fbeff4"],
};

/**
 * The few choices that make a whole theme
 * @param {object} options
 * @param {import("./themeDraft").default} options.draft
 * @param {(value: string, title: string) => Promise<string | null>} options.pickColor
 * @param {{ value: boolean }} options.matchEditor
 * @param {(id: string) => void} options.showScene Shows where a choice is visible
 */
export default function quickControls({
	draft,
	pickColor,
	matchEditor,
	showScene,
}) {
	const strip = themeStrip((theme) => draft.load(theme));
	const accents = swatchRow({
		title: strings["theme-editor:accent"],
		isActive: (color) => isSameColor(color, draft.theme.activeColor),
		getColor: () => draft.theme.activeColor,
		onSelect: (color) => draft.edit((theme) => applyAccent(theme, color)),
		pickColor,
	});
	const backgrounds = swatchRow({
		title: strings["theme-editor:background"],
		isActive: (color) => hasBackground(draft.theme, color),
		getColor: () => getBackground(draft.theme),
		onSelect: (color) => draft.edit((theme) => applyBackground(theme, color)),
		pickColor,
	});
	const modes = ["light", "dark"].map((type) => ({
		type,
		$button: (
			<button type="button" onclick={() => setMode(type)}>
				{strings[type]}
			</button>
		),
	}));
	const $tintedBars = createSwitch("theme-editor:colored-bars", (checked) => {
		showScene("files");
		draft.edit((theme) => setTintedBars(theme, checked));
	});
	const $matchEditor = createSwitch("theme-editor:match-editor", (checked) => {
		matchEditor.value = checked;
		showScene("editor");
		draft.onchange();
	});
	const sliders = [
		createSlider("popupBorderRadius", "theme-editor:corners", "dialogs"),
		createSlider("fileTabWidth", "theme-editor:tab-width", "editor"),
	];
	const $element = (
		<div className="theme-controls scroll">
			<section>
				<h2>{strings["theme-editor:start-from"]}</h2>
				{strip.$element}
			</section>
			<section className="mode-row">
				<div className="segmented">{modes.map(({ $button }) => $button)}</div>
				<button
					type="button"
					className="surprise"
					onclick={() => draft.edit(applyRandomColors)}
				>
					<span className="icon shuffle"></span>
					{strings["theme-editor:shuffle"]}
				</button>
			</section>
			{accents.$element}
			{backgrounds.$element}
			<section>
				{$tintedBars}
				{sliders.map(({ $row }) => $row)}
				{$matchEditor}
			</section>
		</div>
	);

	$matchEditor.checked = matchEditor.value;
	return { $element, update, refreshThemes: strip.refresh };

	function update() {
		const { theme } = draft;
		for (const { type, $button } of modes) {
			$button.setAttribute("aria-pressed", theme.type === type);
		}
		accents.update(ACCENTS);
		backgrounds.update(BACKGROUNDS[theme.type]);
		const tinted = hasTintedBars(theme);
		if ($tintedBars.checked !== tinted) $tintedBars.checked = tinted;
		for (const slider of sliders) slider.update();
	}

	function setMode(type) {
		if (draft.theme.type === type) return;
		draft.edit((theme) => applyMode(theme, type));
	}

	function createSwitch(key, onChange) {
		const $switch = (
			<Checkbox text={strings[key]} checked={false} isSwitch={true} />
		);
		$switch.addEventListener("change", () => onChange($switch.checked));
		return $switch;
	}

	function createSlider(property, key, sceneId) {
		const [min, max] = getSizeLimits(property);
		const $value = <span className="value"></span>;
		const $input = (
			<input
				type="range"
				min={min}
				max={max}
				aria-label={strings[key]}
				onchange={() => draft.endGroup()}
				oninput={() => {
					showScene(sceneId);
					draft.edit((theme) => {
						theme[property] = `${$input.value}px`;
					}, property);
				}}
			/>
		);
		const $row = (
			<label className="slider-row">
				<span className="label">{strings[key]}</span>
				{$value}
				{$input}
			</label>
		);
		return { $row, update };

		function update() {
			$value.textContent = draft.theme[property];
			$input.value = Number.parseInt(draft.theme[property], 10);
		}
	}
}
