import { executeCommand } from "cm/commandRegistry";
import Sidebar from "components/sidebar";
import runInTerminal from "components/terminal/runInTerminal";
import openFile from "lib/openFile";
import { addedFolder } from "lib/openFolder";
import browser from "native/browser";
import FileBrowser from "pages/fileBrowser";
import openProject from "./project";
import type { AppAction, AppActionType, UserApp } from "./types";
import toWebsiteUrl from "./websiteUrl";

/** A document that Android gives access to without its folder */
const SINGLE_DOCUMENT = /^content:(?!.*\/tree\/)/i;

const RUNNERS: Record<AppActionType, (app: UserApp) => unknown> = {
	website: ({ action }) => browser.open(toWebsiteUrl(action.value)),
	link: (app) =>
		openOutside(app, (resolve, reject) =>
			window.system.openInBrowser(
				toWebsiteUrl(app.action.value),
				resolve,
				reject,
			),
		),
	command({ action, title }) {
		if (!executeCommand(action.value, window.editorManager?.editor))
			throw new Error(
				strings["launcher:command-failed"].replace("{name}", title),
			);
	},
	file: ({ action }) =>
		openFile(action.value, {
			render: true,
			mode: SINGLE_DOCUMENT.test(action.value) ? "single" : undefined,
		}),
	folder: ({ action }) => showFolder(action),
	project: openProject,
	terminal: ({ action, title }) =>
		runInTerminal(action.value, { name: title, render: true }),
	phoneApp: (app) =>
		openOutside(app, (resolve, reject) =>
			window.system.launchAppWithFile(
				{ app: app.action.value },
				resolve,
				reject,
			),
		),
};

/** Does what the user set their app to do */
export default async function runAction(app: UserApp): Promise<void> {
	await RUNNERS[app.action.type](app);
}

async function openOutside(
	{ action }: UserApp,
	open: (resolve: () => void, reject: (error: unknown) => void) => void,
): Promise<void> {
	try {
		await new Promise<void>(open);
	} catch (error) {
		console.error(error);
		throw new Error(
			strings["launcher:open-failed"].replace("{name}", action.value),
		);
	}
}

async function showFolder({ value, label }: AppAction): Promise<void> {
	const folder = addedFolder.find(({ url }) => url === value);
	if (!folder) await FileBrowser.openFolder({ url: value, name: label });
	else if (!folder.$node.unclasped) folder.$node.expand();

	const { default: sidebarApps } = await import("sidebarApps");
	sidebarApps.setActiveApp("files");
	Sidebar.show();
}
