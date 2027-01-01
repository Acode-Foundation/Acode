const BYTES_PER_MB = 1024 * 1024;

/**
 * Formats how far a download is.
 *
 * Falls back to the received size when the total size is unknown (e.g. a chunked
 * response without `Content-Length`), avoiding values like "Infinity%" or "NaN%".
 *
 * @param {number} loaded bytes received
 * @param {number} total total bytes, or 0/undefined when unknown
 * @returns {string} empty when there is nothing to show yet
 */
export default function formatDownloadProgress(loaded, total) {
	if (!Number.isFinite(total) || total <= 0) {
		return loaded > 0 ? `${(loaded / BYTES_PER_MB).toFixed(1)} MB` : "";
	}
	return `${Math.floor(Math.min(100, (loaded / total) * 100))}%`;
}
