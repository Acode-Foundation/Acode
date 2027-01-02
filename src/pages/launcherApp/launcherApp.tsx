import "./launcherApp.scss";
import LauncherIcon from "components/launcherIcon";
import Page from "components/page";
import toast from "components/toast";
import select from "dialogs/select";
import actionStack from "lib/actionStack";
import appLauncher from "lib/appLauncher";
import type { AppAction, AppActionType, UserApp } from "lib/appLauncher/types";
import helpers from "utils/helpers";
import getActionFields, { type ActionField } from "./actionFields";
import pickIcon from "./pickIcon";

const ACTION_ID = "launcher-app";

/**
 * Page to make an app for the app drawer, or to change one the user made.
 * @param app without an id, it only fills in a new app
 */
export default function editLauncherApp(app?: Partial<UserApp>): void {
	const id = app?.id ?? helpers.uuid();
	const fields = getActionFields();
	const getField = () => fields.get(action.type) as ActionField;
	const action: AppAction = {
		...(app?.action ?? { type: "website", value: "" }),
	};
	// Such as a phone app from an Android backup, on iOS
	if (!fields.has(action.type))
		Object.assign(action, { type: "website", value: "", label: undefined });
	let icon = app?.icon;

	const $preview = (<span className="preview"></span>) as HTMLElement;
	const $title = (
		<input
			id="launcher-app-title"
			type="text"
			value={app?.title ?? ""}
			placeholder={strings["launcher:name-placeholder"]}
			autocomplete="off"
			maxLength={60}
			oninput={showIcon}
		/>
	) as HTMLInputElement;
	const $type = (
		<button type="button" className="field" onclick={chooseType}></button>
	);
	const $value = (<div className="value"></div>) as HTMLElement;
	const $error = (<p className="error" role="alert" hidden></p>) as HTMLElement;

	const $page = Page(
		app?.id ? strings["launcher:edit"] : strings["launcher:add"],
	);
	$page.id = ACTION_ID;
	$page.body = (
		<form className="main scroll" onsubmit={save}>
			<button type="button" className="pick-icon" onclick={changeIcon}>
				{$preview}
				<span>{strings["launcher:change-icon"]}</span>
			</button>
			<label htmlFor="launcher-app-title">{strings.name}</label>
			{$title}
			<label>{strings["launcher:on-tap"]}</label>
			{$type}
			{$value}
			{$error}
			<button type="submit" className="save">
				{strings.save}
			</button>
		</form>
	);

	actionStack.push({ id: ACTION_ID, action: $page.hide });
	$page.onhide = () => actionStack.remove(ACTION_ID);
	showIcon();
	showAction();
	document.body.append($page as unknown as Node);

	function showIcon(): void {
		$preview.replaceChildren(
			<LauncherIcon title={$title.value.trim() || "?"} icon={icon} />,
		);
	}

	function showAction(): void {
		const { label, placeholder, pick, inputMode } = getField();
		$type.textContent = label;
		$value.replaceChildren(
			pick ? (
				<button
					type="button"
					className={`field${action.value ? "" : " empty"}`}
					onclick={pickValue}
				>
					{action.label || action.value || placeholder}
				</button>
			) : (
				<input
					type="text"
					value={action.value}
					placeholder={placeholder}
					aria-label={label}
					inputMode={inputMode || "text"}
					autocomplete="off"
					autocapitalize="none"
					spellcheck={false}
					oninput={(event: Event) => {
						action.value = (event.target as HTMLInputElement).value;
					}}
				/>
			),
		);
	}

	async function chooseType(): Promise<void> {
		const items = [...fields].map(([type, { label, icon }]) => [
			type,
			label,
			icon,
		]);
		const type = (await select(strings["launcher:on-tap"], items, {
			default: action.type,
		})) as AppActionType | undefined;
		if (!type || type === action.type) return;
		// The port stays, because what an app's page saved belongs to it
		Object.assign(action, { type, value: "", label: undefined });
		showAction();
	}

	async function pickValue(): Promise<void> {
		try {
			const picked = await getField().pick?.();
			if (!picked) return;
			const { title, ...value } = picked;
			Object.assign(action, value);
			if (!$title.value.trim()) {
				$title.value = title;
				showIcon();
			}
			showAction();
		} catch (error) {
			helpers.error(error as Error);
		}
	}

	async function changeIcon(): Promise<void> {
		try {
			const choice = await select(strings["launcher:change-icon"], [
				["image", strings["launcher:choose-image"], "image"],
				["initials", strings["launcher:use-initials"], "text_format"],
			]);
			if (!choice) return;
			if (choice === "image") icon = (await pickIcon()) ?? icon;
			else icon = undefined;
			showIcon();
		} catch (error) {
			helpers.error(error as Error);
		}
	}

	async function save(event: Event): Promise<void> {
		event.preventDefault();
		const title = $title.value.trim();
		const value = action.value.trim();
		const { isValid } = getField();
		if (!title || !value) return showError(strings["launcher:incomplete"]);
		if (isValid && !isValid(value)) return showError(strings["invalid value"]);

		try {
			await appLauncher.saveUserApps({
				id,
				title,
				icon,
				action: { ...action, value },
			});
			$page.hide();
			if (!app?.id) toast(strings["launcher:added"]);
		} catch (error) {
			helpers.error(error as Error);
		}
	}

	function showError(message: string): void {
		$error.textContent = message;
		$error.hidden = false;
	}
}
