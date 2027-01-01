import { getRegisteredCommands } from "cm/commandRegistry";
import palette from "components/palette";
import alert from "dialogs/alert";
import { hasIndexPage } from "lib/appLauncher/project";
import type { AppActionType } from "lib/appLauncher/types";
import { isUrl, isWebsite } from "lib/appLauncher/websiteUrl";
import platform from "lib/platform";
import FileBrowser from "pages/fileBrowser";

interface PickedValue {
	value: string;
	label: string;
}

export interface ActionField {
	label: string;
	icon: string;
	placeholder: string;
	inputMode?: "url";
	isValid?(value: string): boolean;
	/** Chooses the value, for actions whose value isn't typed */
	pick?(): Promise<PickedValue | undefined>;
}

/** What an app can do when tapped, and how its value is entered */
export default function getActionFields(): Map<AppActionType, ActionField> {
	const fields: Record<AppActionType, ActionField> = {
		website: {
			label: strings["launcher:open-website"],
			icon: "public",
			placeholder: "https://example.com",
			inputMode: "url",
			isValid: isWebsite,
		},
		link: {
			label: strings["launcher:open-link"],
			icon: "open_in_browser",
			placeholder: "https://example.com, mailto:me@example.com",
			inputMode: "url",
			isValid: isUrl,
		},
		command: {
			label: strings["launcher:run-command"],
			icon: "code",
			placeholder: strings["launcher:choose-command"],
			pick: pickCommand,
		},
		file: {
			label: strings["open file"],
			icon: "documents",
			placeholder: strings["launcher:choose-file"],
			pick: () => pickPath("file"),
		},
		folder: {
			label: strings["open folder"],
			icon: "folder",
			placeholder: strings["launcher:choose-folder"],
			pick: () => pickPath("folder"),
		},
		project: {
			label: strings["launcher:open-project"],
			icon: "play_arrow",
			placeholder: strings["launcher:choose-project"],
			pick: pickProject,
		},
		terminal: {
			label: strings["launcher:run-in-terminal"],
			icon: "terminal",
			placeholder: "npm start",
		},
		phoneApp: {
			label: strings["launcher:open-phone-app"],
			icon: "phone_android",
			placeholder: "com.example.app",
			isValid: (value) => /^[a-z]\w*(\.\w+)+$/i.test(value),
		},
	};
	const types = Object.keys(fields) as AppActionType[];
	return new Map(
		types
			.filter((type) => type !== "phoneApp" || platform.androidIntents)
			.map((type) => [type, fields[type]]),
	);
}

function pickCommand(): Promise<PickedValue | undefined> {
	return new Promise((resolve) => {
		const commands = getRegisteredCommands();
		palette(
			() =>
				commands.map(({ name, description }) => ({
					value: name,
					text: description ?? name,
				})),
			(name: string) => {
				const command = commands.find((command) => command.name === name);
				if (command)
					resolve({ value: name, label: command.description ?? name });
			},
			strings["type command"],
			() => resolve(undefined),
		);
	});
}

async function pickPath(
	mode: "file" | "folder",
): Promise<PickedValue | undefined> {
	try {
		const { url, name } = await FileBrowser(mode);
		return { value: url, label: name };
	} catch {
		// Closed without a choice
		return undefined;
	}
}

async function pickProject(): Promise<PickedValue | undefined> {
	const folder = await pickPath("folder");
	if (!folder || (await hasIndexPage(folder.value))) return folder;
	alert(strings.info, strings["launcher:no-index-page"]);
	return undefined;
}
