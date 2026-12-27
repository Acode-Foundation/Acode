import confirm from "dialogs/confirm";
import themes from "theme/list";
import { deleteTheme, getSavedThemes } from "./savedThemes";

const EXCLUDED_THEMES = ["system", "custom"];

/**
 * The user's saved themes and the built-in ones, as starting points
 * @param {(theme: import("theme/builder").default) => void} onSelect
 */
export default function themeStrip(onSelect) {
	const $element = <div className="theme-strip"></div>;
	refresh();
	return { $element, refresh };

	function refresh() {
		const builtIn = themes
			.list()
			.filter(({ id }) => !EXCLUDED_THEMES.includes(id))
			.map(({ id }) => themes.get(id));
		$element.replaceChildren(
			...getSavedThemes().map((theme) => createCard(theme, true)),
			...builtIn.map((theme) => createCard(theme)),
		);
	}

	function createCard(theme, isSaved = false) {
		const $card = (
			<div className="theme-card">
				<button type="button" onclick={() => onSelect(theme)}>
					<span className="thumbnail">
						<span className="thumbnail-bar"></span>
						<span className="thumbnail-line"></span>
						<span className="thumbnail-accent"></span>
					</span>
					<span className="name">{theme.name}</span>
				</button>
				{isSaved && (
					<button
						type="button"
						className="icon clearclose"
						aria-label={strings.delete}
						onclick={() => remove(theme.name)}
					></button>
				)}
			</div>
		);
		$card.get(".thumbnail").style.cssText = theme.cssVariables;
		return $card;
	}

	async function remove(name) {
		const message = strings["theme-editor:delete-theme"].replace(
			"{name}",
			name,
		);
		if (
			!(await confirm(strings.warning, message, false, {
				confirmText: strings.delete,
				danger: true,
			}))
		)
			return;
		await deleteTheme(name);
		refresh();
	}
}
