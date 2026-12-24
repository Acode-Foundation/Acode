import Carousel from "./carousel";

const MOCK_COLORS = {
	"--mock-header": "primaryColor",
	"--mock-header-text": "primaryTextColor",
	"--mock-body": "secondaryColor",
	"--mock-text": "secondaryTextColor",
	"--mock-active": "activeColor",
	"--mock-button": "buttonBackgroundColor",
	"--mock-button-text": "buttonTextColor",
};

/**
 * @param {object} options
 * @param {import("theme/builder").default[]} options.themes
 * @param {import("theme/builder").default} [options.selected]
 * @param {AbortSignal} options.signal Aborts when the page closes
 */
export default function ThemePreview({ themes, selected, signal }) {
	const $stage = <div className="mock-stage" aria-hidden="true"></div>;
	const $tiles = themes.map((theme) => <ThemeTile theme={theme} />);
	const index = themes.indexOf(selected);

	return (
		<div className="theme-previews">
			{$stage}
			<Carousel
				items={$tiles}
				size={64}
				selected={index < 0 ? Math.floor(themes.length / 2) : index}
				signal={signal}
				onSelect={select}
			/>
		</div>
	);

	function select(index) {
		showTheme($stage, themes[index]);
		$tiles.forEach(($tile, tileIndex) => {
			$tile.setAttribute("aria-pressed", String(tileIndex === index));
		});
	}
}

/** Spreads the theme over the one shown before, from the tile in the middle. */
function showTheme($stage, theme) {
	const $screen = <MockScreen />;
	paint($screen, theme);

	if (
		!$stage.childElementCount ||
		document.body.classList.contains("no-animation")
	) {
		$stage.replaceChildren($screen);
		return;
	}

	$stage.append($screen);
	const sweep = $screen.animate(
		[
			{ clipPath: "circle(0% at 50% 100%)" },
			{ clipPath: "circle(120% at 50% 100%)" },
		],
		{ duration: 450, easing: "ease-out" },
	);
	sweep.onfinish = () => {
		while ($screen.previousSibling) $screen.previousSibling.remove();
	};
}

function paint($element, theme) {
	for (const [name, key] of Object.entries(MOCK_COLORS)) {
		$element.style.setProperty(name, theme[key]);
	}
}

/** The colors of the theme, split diagonally */
function ThemeTile({ theme }) {
	const $tile = (
		<button type="button" className="theme-tile" aria-label={theme.name}>
			<span className="tile-colors"></span>
		</button>
	);
	paint($tile, theme);
	return $tile;
}

/** The app's settings, which are colored by the app theme. The code is not. */
function MockScreen() {
	return (
		<div className="mock-screen">
			<div className="mock-header">
				<span className="icon arrow_back"></span>
				<span className="mock-title">{strings["app settings"]}</span>
				<span className="icon search"></span>
			</div>
			<div className="mock-label">{strings["settings-category-interface"]}</div>
			<div className="mock-row">
				<span className="mock-text">{strings.fullscreen}</span>
				<span className="mock-switch on"></span>
			</div>
			<div className="mock-row">
				<span className="mock-text">{strings["vibrate on tap"]}</span>
				<span className="mock-switch"></span>
			</div>
		</div>
	);
}
