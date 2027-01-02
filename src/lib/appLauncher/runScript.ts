import fsOperation from "fileSystem";
import createPluginPage from "lib/createPluginPage";
import { connect } from "lib/pluginContext";
import { escapeHtml } from "utils/codeHighlight";
import helpers from "utils/helpers";
import Url from "utils/Url";
import { isLocalScript } from "./appFile";
import checkFileExists from "./checkFileExists";
import readFileName from "./readFileName";
import type { UserApp } from "./types";

/**
 * Runs the user's JavaScript file with what a plugin gets: the `acode` global,
 * the URL of its folder as `baseUrl` and a page of its own as `$page`. Without
 * a `baseUrl`, it can read its other files next to `scriptUrl`.
 */
export default async function runScript(app: UserApp): Promise<void> {
	const { id, title, action } = app;
	await checkFileExists(action);
	// A restored backup may call another kind of file a script
	const fileName = (await readFileName(action.value)) ?? "";
	if (!isLocalScript(action.value, fileName))
		throw new Error(strings["launcher:choose-script"]);
	// As for plugins, before any code that isn't Acode's could claim the session
	await connect();
	const source = (await fsOperation(action.value).readFile("utf-8")) as string;
	const baseUrl = await getBaseUrl(action.value);
	try {
		await compile(source, fileName)(
			baseUrl,
			createPluginPage(title, `launcher-${id}`),
			action.value,
		);
	} catch (error) {
		if (isCancelled(error)) return;
		console.error(error);
		// The error dialog shows HTML
		throw new Error(
			strings["launcher:script-failed"]
				.replace("{name}", () => escapeHtml(title))
				.replace("{error}", () => escapeHtml(getMessage(error))),
		);
	}
}

/** The message of a mistake in the script may contain "cancel" too. */
function isCancelled(error: unknown): boolean {
	if (error instanceof Error) return (error as { code?: number }).code === 0;
	return helpers.isCancelled(error);
}

/** Acode's file functions reject with objects that aren't errors. */
function getMessage(error: unknown): string {
	const message =
		error && typeof error === "object" && "message" in error
			? error.message
			: error;
	if (!message || typeof message === "object")
		return strings["an error occurred"];
	return String(message);
}

/** A function's own scope lets a script declare the same names each time it runs. */
function compile(
	source: string,
	fileName: string,
): (baseUrl: string, $page: unknown, scriptUrl: string) => Promise<void> {
	return new Function(
		"baseUrl",
		"$page",
		"scriptUrl",
		`return (async () => {${source}\n})();\n//# sourceURL=${encodeURI(fileName)}`,
	) as ReturnType<typeof compile>;
}

/** The WebView can't load files of a folder that Android's picker gave access to. */
async function getBaseUrl(url: string): Promise<string> {
	if (!url.startsWith("file:")) return "";
	return helpers.toInternalUri(Url.dirname(url));
}
