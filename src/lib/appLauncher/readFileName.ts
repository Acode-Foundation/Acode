import fsOperation from "fileSystem";
import Url from "utils/Url";

/**
 * The real name of an app's file, which the app's label may not match. Android's
 * documents can have an ID instead of a name in their URL, so their provider is
 * asked. Undefined if it doesn't answer, such as on another phone.
 */
export default async function readFileName(
	url: string,
): Promise<string | undefined> {
	if (!/^content:/i.test(url)) return Url.entryName(url);
	try {
		return (await fsOperation(url).stat()).name || undefined;
	} catch (error) {
		console.warn("Unable to read the name of", url, error);
		return undefined;
	}
}
