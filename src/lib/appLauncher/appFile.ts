import Url from "utils/Url";
import type { AppAction } from "./types";

/** An app that shows an HTML file, with storage and a port of its own. */
export function isWebApp({ type, value, label }: AppAction): boolean {
	return type === "file" && isWebPage(label || Url.entryName(value));
}

/** An app that shows a Markdown file. */
export function isMarkdownApp({ type, value, label }: AppAction): boolean {
	return type === "file" && isMarkdown(label || Url.entryName(value));
}

/**
 * A script has the same access as a plugin, so a restored backup must not make
 * an app run one from a server.
 */
export function isLocalScript(
	url: string,
	fileName = Url.entryName(url),
): boolean {
	return /^(?:file|content):/i.test(url) && /\.js$/i.test(fileName);
}

/** What an app made from a file does, if the file opens as more than text. */
export function getFileAction(
	url: string,
	fileName: string,
): AppAction | undefined {
	const action = { value: url, label: fileName };
	if (isLocalScript(url, fileName)) return { type: "script", ...action };
	if (isWebPage(fileName) || isMarkdown(fileName))
		return { type: "file", ...action };
	return undefined;
}

/** A document that Android gives access to without its folder */
export function isSingleDocument(url: string): boolean {
	return /^content:(?!.*\/tree\/)/i.test(url);
}

/** An index page is named after its folder, because its own name says nothing. */
export function getAppTitle(url: string, fileName: string): string {
	const title = fileName.replace(/(?!^)\.[^.]+$/, "");
	if (!/^(?:index|readme)$/i.test(title) || isSingleDocument(url)) return title;
	return Url.entryName(Url.dirname(url).replace(/\/$/, "")) || title;
}

function isWebPage(fileName: string): boolean {
	return /\.html?$/i.test(fileName);
}

function isMarkdown(fileName: string): boolean {
	return /\.md$/i.test(fileName);
}
