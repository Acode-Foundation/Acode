import fsOperation from "fileSystem";
import helpers from "utils/helpers";
import config from "./config";
import platform from "./platform";

const STREAM_TIMEOUT = 60000;

/**
 * Reads a plugin archive from the Acode registry, a remote URL or a local file.
 * @param {string} url
 * @param {(loaded: number, total: number) => void} onprogress total is 0 when unknown
 * @param {AbortSignal} signal
 * @param {Record<string, string>} [headers] sent to the Acode registry only
 * @returns {Promise<ArrayBuffer>}
 */
export default async function downloadPlugin(url, onprogress, signal, headers) {
	if (!/^https?:/.test(url)) return fsOperation(url).readFile();

	try {
		if (url.includes(config.API_BASE)) {
			return await fsOperation(url).readFile(
				undefined,
				onprogress,
				headers,
				signal,
			);
		}
		if (platform.isIOS) return await streamArchive(url, onprogress, signal);
		return await requestArchive(url);
	} catch (error) {
		throw createDownloadError(error);
	}
}

async function streamArchive(url, onprogress, signal) {
	const response = await system.httpStream(url, {
		connectTimeout: STREAM_TIMEOUT,
		readTimeout: STREAM_TIMEOUT,
		signal,
	});
	if (!response.ok) {
		await response.body?.cancel();
		throw { status: response.status };
	}

	// The native side delivers decompressed bytes, so an encoded length is wrong.
	const total = response.headers.has("Content-Encoding")
		? 0
		: Number(response.headers.get("Content-Length"));
	const reader = response.body.getReader();
	const chunks = [];
	let loaded = 0;

	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		loaded += value.byteLength;
		onprogress(loaded, total);
	}

	return new Blob(chunks).arrayBuffer();
}

function requestArchive(url) {
	return new Promise((resolve, reject) => {
		Bridge.http.sendRequest(
			url,
			{ method: "GET", responseType: "arraybuffer" },
			(response) => resolve(response.data),
			reject,
		);
	});
}

/**
 * @param {unknown} reason an Error, the registry's response body, or a failed response
 * @returns {Error}
 */
function createDownloadError(reason) {
	if (reason?.status > 0) return new Error(`HTTP ${reason.status}`);
	const message = helpers.parseJSON(reason)?.error || strings["error-network"];
	return new Error(message, { cause: reason?.error || reason });
}
