import palette from "components/palette";
import config from "lib/config";
import appSettings from "lib/settings";
import CustomTheme from "pages/customTheme";
import themes, { updateSystemThemeWatcher } from "theme/list";
import changeEditorTheme from "../changeEditorTheme";
import themeItem from "../themeItem";

export default function changeTheme(type = "editor") {
	if (type === "editor") return changeEditorTheme();
	palette(
		() => generateHints(type),
		(value) => onselect(value),
		strings["app theme"],
	);
}

function generateHints(type) {
	// Editor handled by changeEditorTheme

	// App themes
	const currentTheme = appSettings.value.appTheme;
	const availableThemes = themes
		.list()
		.filter((theme) => !(theme.version === "paid" && !config.HAS_PRO));

	return availableThemes.map((theme) => {
		return {
			value: JSON.stringify({
				type: "app",
				theme: theme.id,
			}),
			search: theme.name,
			text: themeItem({
				name: theme.name,
				isDark: theme.type === "dark",
				isCurrent: theme.id === currentTheme,
			}),
		};
	});
}

function onselect(value) {
	if (!value) return;

	const selection = JSON.parse(value);

	if (selection.type === "editor") {
		editorManager.editor.setTheme(selection.theme);
		appSettings.update(
			{
				editorTheme: selection.theme,
			},
			false,
		);
	} else {
		if (selection.theme === "custom") {
			CustomTheme();
			return;
		}
		// The settings listener misses a switch back to the last saved theme.
		updateSystemThemeWatcher(selection.theme);
		themes.apply(selection.theme, true);
	}
}
