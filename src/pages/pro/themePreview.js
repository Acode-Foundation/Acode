import Carousel from "./carousel";

const MOCK_COLORS = {
	"--mock-header": "primaryColor",
	"--mock-header-text": "primaryTextColor",
	"--mock-body": "secondaryColor",
	"--mock-text": "secondaryTextColor",
	"--mock-link": "linkTextColor",
	"--mock-active": "activeColor",
	"--mock-button": "buttonBackgroundColor",
	"--mock-button-text": "buttonTextColor",
};

/** Lines of code as [color, width in percent] */
const MOCK_CODE = [
	[
		["active", 14],
		["text", 20],
		["link", 26],
	],
	[
		["indent", 6],
		["link", 18],
		["text", 30],
	],
	[
		["indent", 6],
		["active", 12],
		["text", 16],
		["link", 12],
	],
	[["text", 8]],
];

/**
 * @param {object} options
 * @param {import("theme/builder").default[]} options.themes
 * @param {import("theme/builder").default} [options.selected]
 * @param {AbortSignal} options.signal Aborts when the page closes
 */
export default function ThemePreview({ themes, selected, signal }) {
	const $screen = <MockScreen />;
	const $swatches = themes.map((theme) => (
		<button
			type="button"
			className="theme-swatch"
			aria-label={theme.name}
			style={{ backgroundColor: theme.primaryColor }}
		>
			<span style={{ backgroundColor: theme.activeColor }}></span>
		</button>
	));
	const index = themes.indexOf(selected);

	return (
		<div className="theme-previews">
			{$screen}
			<Carousel
				items={$swatches}
				size={52}
				selected={index < 0 ? Math.floor(themes.length / 2) : index}
				signal={signal}
				onSelect={select}
			/>
		</div>
	);

	function select(index) {
		for (const [name, key] of Object.entries(MOCK_COLORS)) {
			$screen.style.setProperty(name, themes[index][key]);
		}
		$swatches.forEach(($swatch, swatchIndex) => {
			$swatch.setAttribute("aria-pressed", String(swatchIndex === index));
		});
	}
}

function MockScreen() {
	return (
		<div className="mock-screen" aria-hidden="true">
			<div className="mock-header">
				<span className="icon menu"></span>
				<span className="mock-file">index.js</span>
				<span className="icon play_arrow"></span>
				<span className="icon more_vert"></span>
			</div>
			<div className="mock-body">
				{MOCK_CODE.map((line) => (
					<div className="mock-line">
						{line.map(([kind, width]) => (
							<span className={kind} style={{ width: `${width}%` }}></span>
						))}
					</div>
				))}
				<span className="mock-button">{strings.save}</span>
			</div>
		</div>
	);
}
