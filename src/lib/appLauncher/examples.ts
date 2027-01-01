import config from "lib/config";
import type { UserApp } from "./types";

/** Shown until the user changes their apps. They are the user's own to edit or delete. */
export default function createExampleApps(): UserApp[] {
	return [
		{
			id: "example-docs",
			title: strings.documentation,
			icon: "help",
			action: { type: "website", value: config.DOCS_URL },
		},
		{
			id: "example-github",
			title: "GitHub",
			icon: "github",
			action: { type: "website", value: config.GITHUB_URL },
		},
		{
			id: "example-terminal",
			title: strings.terminal,
			icon: "terminal",
			action: {
				type: "command",
				value: "openTerminal",
				label: "Open Terminal",
			},
		},
		{
			id: "example-theme",
			title: strings["change theme"],
			icon: "palette",
			action: {
				type: "command",
				value: "changeAppTheme",
				label: "Change App Theme",
			},
		},
	];
}
