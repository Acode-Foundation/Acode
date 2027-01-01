import fsOperation from "fileSystem";
import Url from "utils/Url";
import writeOrCreateFile from "utils/writeOrCreateFile";

let remoteRead: Promise<unknown> = Promise.resolve();

/** Finds or makes a path that the native server can read a file from. */
export default async function getServedPath(url: string): Promise<string> {
	if (url.startsWith("file:")) return url;
	if (url.startsWith("content:"))
		return new Promise((resolve, reject) => {
			sdcard.formatUri(url, resolve, reject);
		});

	// One at a time, because requests for the same file share its local copy
	const copy = remoteRead.then(() => copyRemoteFile(url));
	remoteRead = copy.catch(() => {});
	return copy;
}

async function copyRemoteFile(url: string): Promise<string> {
	const content = await fsOperation(url).readFile();
	const protocol = Url.getProtocol(url);
	if (/^s?ftp:/.test(protocol)) {
		// Reading the file made this copy
		return Url.join(CACHE_STORAGE, protocol.slice(0, -1) + url.hashCode());
	}
	return writeOrCreateFile(CACHE_STORAGE, url.hashCode(), content);
}
