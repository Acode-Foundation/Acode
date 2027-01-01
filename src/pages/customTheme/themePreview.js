import { getThemeConfig } from "cm/themes";
import previewScenes from "./previewScenes";

const CODE_COLORS = [
	"background",
	"foreground",
	"keyword",
	"function",
	"string",
	"comment",
];

/**
 * A small mock of the app. Tapping a part of it picks that part's color.
 * @param {(key: string) => void} onPick
 */
export default function themePreview(onPick) {
	const scenes = previewScenes().map(({ id, label, $element }) => ({
		id,
		$scene: $element,
		$tab: (
			<button type="button" onclick={() => show(id)}>
				{label}
			</button>
		),
	}));
	const $mock = (
		<div className="mock" onclick={handleClick}>
			{scenes.map(({ $scene }) => $scene)}
		</div>
	);
	const $element = (
		<div className="theme-preview">
			{$mock}
			<p>{strings["theme-editor:preview-hint"]}</p>
			<div className="segmented compact">{scenes.map(({ $tab }) => $tab)}</div>
		</div>
	);

	show(scenes[0].id);
	return { $element, update, show, highlight };

	/**
	 * @param {import("theme/builder").default} theme
	 * @param {string} editorTheme Id of the editor theme the code is shown in
	 */
	function update(theme, editorTheme) {
		$mock.style.cssText = theme.cssVariables;
		const config = getThemeConfig(editorTheme);
		for (const name of CODE_COLORS) {
			$mock.style.setProperty(
				`--code-${name}`,
				config[name] ?? config.foreground,
			);
		}
	}

	function show(sceneId) {
		for (const { id, $scene, $tab } of scenes) {
			$scene.hidden = id !== sceneId;
			$tab.setAttribute("aria-pressed", id === sceneId);
		}
	}

	/** Points out the parts that use a color, or opens the scene that uses it most. */
	function highlight(key) {
		const selector = `[data-color="${key}"]`;
		const matches = scenes
			.map(({ id, $scene }) => ({
				id,
				isOpen: !$scene.hidden,
				$parts: [...$scene.getAll(selector)],
			}))
			.filter(({ $parts }) => $parts.length)
			.sort((a, b) => b.isOpen - a.isOpen || b.$parts.length - a.$parts.length);
		if (!matches.length) return;
		const [{ id, $parts }] = matches;
		show(id);
		for (const $part of $parts) {
			$part.classList.remove("changed");
			// Reading the size restarts the animation when it is still running.
			void $part.offsetWidth;
			$part.classList.add("changed");
		}
	}

	function handleClick({ target }) {
		const key = target.closest("[data-color]")?.dataset.color;
		if (key) onPick(key);
	}
}
