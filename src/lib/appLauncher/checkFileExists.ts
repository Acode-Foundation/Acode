import fsOperation from "fileSystem";
import { escapeHtml } from "utils/codeHighlight";
import type { AppAction } from "./types";

/** Tells the user which file is missing, instead of opening an app without it. */
export default async function checkFileExists({
	value,
	label,
}: AppAction): Promise<void> {
	if (await fsOperation(value).exists()) return;
	throw new Error(
		strings["file has been deleted"].replace("{file}", () =>
			escapeHtml(label || value),
		),
	);
}
