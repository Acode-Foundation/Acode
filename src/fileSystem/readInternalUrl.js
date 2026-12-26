import ajax from "lib/ajax";

/**
 * Streams a file through its WebView URL, while the bridge needs several
 * copies of it in memory.
 * @param {string} url
 * @returns {Promise<ArrayBuffer|null>} null when the native path has to read
 * the file instead, so missing files and other failures keep its errors.
 */
export default async function readInternalUrl(url) {
	let data;
	try {
		data = await ajax({ url, responseType: "arraybuffer" });
	} catch {
		return null;
	}
	// The WebView reports success without data when it can't allocate the buffer.
	if (!data) throw new Error("OutOfMemoryError: the file is too large to read");
	return data;
}
