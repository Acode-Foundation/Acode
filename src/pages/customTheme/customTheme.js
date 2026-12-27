import "./customTheme.scss";
import Contextmenu from "components/contextmenu";
import Page from "components/page";
import TabView from "components/tabView";
import toast from "components/toast";
import color from "dialogs/color";
import confirm from "dialogs/confirm";
import prompt from "dialogs/prompt";
import actionStack from "lib/actionStack";
import settings from "lib/settings";
import { isDeviceDarkTheme } from "lib/systemConfiguration";
import ThemeBuilder from "theme/builder";
import themes from "theme/list";
import { setColor } from "theme/palette";
import { parseThemeCode, stringifyThemeCode } from "theme/themeCode";
import helpers from "utils/helpers";
import applyCustomTheme, { getMatchingEditorTheme } from "./applyCustomTheme";
import { getColorLabel } from "./colorGroups";
import colorList from "./colorList";
import quickControls from "./quickControls";
import { saveTheme } from "./savedThemes";
import ThemeDraft from "./themeDraft";
import themePreview from "./themePreview";

const ACTION_ID = "custom-theme";

/**
 * Theme editor
 * @param {object} [options]
 * @param {() => void} [options.onSave]
 */
export default function CustomThemeInclude({ onSave } = {}) {
	const draft = new ThemeDraft(getStartingTheme());
	const matchEditor = { value: true };
	const preview = themePreview(pickThemeColor);
	const quick = quickControls({
		draft,
		pickColor,
		matchEditor,
		showScene: preview.show,
	});
	const colors = colorList({ draft, onPick: pickThemeColor });
	const $undo = (
		<span
			className="icon undo"
			attr-action="undo"
			onclick={() => draft.undo()}
		></span>
	);
	const $more = <span className="icon more_vert" attr-action="more"></span>;
	const $page = Page(`${strings.custom} ${strings.theme}`.capitalize(), {
		lead: (
			<span
				className="icon arrow_back"
				attr-action="go-back"
				onclick={() => actionStack.pop()}
			></span>
		),
	});

	$page.header.append(
		$undo,
		<span className="icon check" attr-action="save" onclick={save}></span>,
		$more,
	);
	Contextmenu({
		toggler: $more,
		top: "8px",
		right: "8px",
		transformOrigin: "top right",
		items: [
			[strings["theme-editor:save-copy"], "save-copy"],
			[strings["theme-editor:copy-code"], "copy-code"],
			[strings["theme-editor:paste-code"], "paste-code"],
			[strings.reset, "reset"],
		],
		onselect: handleMenu,
	});
	$page.body = (
		<TabView id="custom-theme" disableSwipe={true}>
			{preview.$element}
			<div className="options">
				<span
					className="active"
					onclick={() => showTab(quick.$element)}
					tabindex={0}
				>
					{strings["theme-editor:quick"]}
				</span>
				<span onclick={() => showTab(colors.$element)} tabindex={0}>
					{strings["theme-editor:all-colors"]}
				</span>
			</div>
			{quick.$element}
			{colors.$element}
		</TabView>
	);

	draft.onchange = update;
	update();
	showTab(quick.$element);
	app.append($page);
	helpers.showAd();
	actionStack.push({ id: ACTION_ID, action: close });
	$page.onhide = () => actionStack.remove(ACTION_ID);

	function update() {
		$undo.classList.toggle("disabled", !draft.canUndo);
		preview.update(
			draft.theme,
			matchEditor.value
				? getMatchingEditorTheme(draft.theme)
				: settings.value.editorTheme,
		);
		quick.update();
		colors.update();
	}

	function showTab($tab) {
		for (const { $element } of [quick, colors]) {
			$element.hidden = $element !== $tab;
		}
	}

	async function pickThemeColor(key) {
		const value = await pickColor(draft.theme[key], getColorLabel(key));
		if (!value) return;
		draft.edit((theme) => setColor(theme, key, value));
		preview.highlight(key);
	}

	async function save() {
		try {
			await applyCustomTheme(draft.theme, matchEditor.value);
			draft.markSaved();
			toast(strings["theme-editor:applied"]);
			onSave?.();
		} catch (error) {
			helpers.error(error);
		}
	}

	async function close() {
		if (draft.isDirty) {
			// Going back again while the question is open must close only the question.
			actionStack.push({ id: ACTION_ID, action: close });
			const discard = await confirm(
				strings.warning,
				strings["theme-editor:discard"],
				false,
				{ danger: true },
			);
			if (!discard) return;
		}
		$page.hide();
	}

	function handleMenu(action) {
		if (action === "save-copy") saveCopy();
		else if (action === "copy-code") copyCode();
		else if (action === "paste-code") pasteCode();
		else if (action === "reset") {
			draft.load(themes.get(isDeviceDarkTheme() ? "dark" : "light"));
		}
	}

	async function saveCopy() {
		const name = await prompt(strings["theme-editor:save-copy"], "", "text", {
			placeholder: strings.name,
			required: true,
			test: (value) => Boolean(value.trim()),
		});
		if (!name) return;
		await saveTheme(draft.theme, name.trim());
		quick.refreshThemes();
	}

	function copyCode() {
		Bridge.clipboard.copy(stringifyThemeCode(draft.theme));
		toast(strings["copied to clipboard"]);
	}

	async function pasteCode() {
		const copied = await readClipboard();
		const code = await prompt(
			strings["theme-editor:paste-code"],
			parseThemeCode(copied) ? copied : "",
			"textarea",
			{
				required: true,
				capitalize: false,
				test: (value) => Boolean(parseThemeCode(value)),
			},
		);
		if (code) draft.load(parseThemeCode(code));
	}
}

/** The saved custom theme, or the current look when there isn't one yet. */
function getStartingTheme() {
	const customTheme = themes.get("custom");
	const untouched = new ThemeBuilder("Custom");
	const isUntouched = customTheme.cssVariables === untouched.cssVariables;
	if (!isUntouched) return customTheme;
	return themes.get(settings.value.appTheme) ?? customTheme;
}

function readClipboard() {
	return new Promise((resolve) => {
		Bridge.clipboard.paste(
			(text) => resolve(text || ""),
			() => resolve(""),
		);
	});
}

async function pickColor(value, title) {
	try {
		return await color(value, undefined, title);
	} catch {
		return null;
	}
}
