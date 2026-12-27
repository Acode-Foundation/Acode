import { getThemes } from "cm/themes";
import palette from "components/palette";
import appSettings from "lib/settings";
import themeItem from "../themeItem";

export default function changeEditorTheme() {
	palette(generateHints, onselect, strings["editor theme"]);
}

function generateHints() {
	const themes = getThemes();
	const current = String(
		appSettings.value.editorTheme || "one_dark",
	).toLowerCase();
	return themes.map((t) => {
		return {
			value: t.id,
			search: t.caption,
			text: themeItem({
				name: t.caption,
				isDark: t.isDark,
				isCurrent: current === t.id,
			}),
		};
	});
}

function onselect(themeId) {
	if (!themeId) return;
	const ok = editorManager.editor.setTheme(themeId);
	if (!ok) return;
	appSettings.update({ editorTheme: themeId }, false);
}
