import { getAppTitle, isLocalScript } from "lib/appLauncher/appFile";
import type { AppActionType } from "lib/appLauncher/types";
import { isWebsite } from "lib/appLauncher/websiteUrl";
import platform from "lib/platform";
import FileBrowser from "pages/fileBrowser";

interface PickedValue {
	value: string;
	label: string;
	/** The name that an app gets if it has none yet */
	title: string;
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
		file: {
			label: strings["open file"],
			icon: "documents",
			placeholder: strings["launcher:choose-file"],
			pick: pickFile,
		},
		script: {
			label: strings["launcher:run-script"],
			icon: "play_arrow",
			placeholder: strings["launcher:choose-script"],
			pick: pickScript,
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

async function pickScript(): Promise<PickedValue | undefined> {
	const picked = await pickFile();
	if (picked && !isLocalScript(picked.value, picked.label))
		throw new Error(strings["launcher:choose-script"]);
	return picked;
}

async function pickFile(): Promise<PickedValue | undefined> {
	try {
		const { url, name } = await FileBrowser("file");
		return { value: url, label: name, title: getAppTitle(url, name) };
	} catch {
		// Closed without a choice
		return undefined;
	}
}
