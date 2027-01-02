import fsOperation from "fileSystem";
import Url from "utils/Url";

/**
 * Writes a file, whether or not it exists yet.
 * @param {string} directory
 * @param {string} name
 * @param {FileContent} content
 * @returns {Promise<string>} url of the file
 */
export default async function writeOrCreateFile(directory, name, content) {
	const url = Url.join(directory, name);
	const file = fsOperation(url);
	if (await file.exists()) await file.writeFile(content);
	else await fsOperation(directory).createFile(name, content);
	return url;
}
