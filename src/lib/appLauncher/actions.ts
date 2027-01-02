import openFile from "lib/openFile";
import browser from "native/browser";
import { escapeHtml } from "utils/codeHighlight";
import helpers from "utils/helpers";
import { isMarkdownApp, isSingleDocument, isWebApp } from "./appFile";
import runScript from "./runScript";
import type { AppActionType, UserApp } from "./types";
import openWebApp from "./webApp";
import toWebsiteUrl from "./websiteUrl";

const RUNNERS: Record<AppActionType, (app: UserApp) => unknown> = {
	website: openWebsite,
	file: showFile,
	script: runScript,
	phoneApp: openPhoneApp,
};

/** Does what the user set their app to do */
export default async function runAction(app: UserApp): Promise<void> {
	await RUNNERS[app.action.type](app);
}

function openWebsite({ action }: UserApp): void {
	browser.open(toWebsiteUrl(action.value), false, {
		onError: (error) => helpers.error(error),
	});
}

async function showFile(app: UserApp): Promise<void> {
	const { action } = app;
	if (isWebApp(action)) return openWebApp(app);
	if (isMarkdownApp(action)) {
		const { openMarkdownApp } = await import("pages/markdownPreview");
		return openMarkdownApp(action.value);
	}
	await openFile(action.value, {
		render: true,
		mode: isSingleDocument(action.value) ? "single" : undefined,
	});
}

async function openPhoneApp({ action }: UserApp): Promise<void> {
	try {
		await new Promise<void>((resolve, reject) => {
			window.system.launchAppWithFile(
				{ app: action.value },
				() => resolve(),
				reject,
			);
		});
	} catch (error) {
		console.error(error);
		throw new Error(
			strings["launcher:open-failed"].replace("{name}", () =>
				escapeHtml(action.value),
			),
		);
	}
}
