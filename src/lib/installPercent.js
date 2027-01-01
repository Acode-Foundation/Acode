const DOWNLOAD_SHARE = 0.6;
const WRITE_SHARE = 0.9;

/**
 * How far an install is as a single percentage. The download, the dependencies
 * and the written files each fill the next part of it, so it never goes back.
 */
export default class InstallPercent {
	/** Null until the size of something is known. */
	value = null;
	#plugin = createPart(0, 100);
	#current = this.#plugin;
	#dependencySize = 0;

	/**
	 * @param {number} loaded bytes received
	 * @param {number} total total bytes, or 0 when unknown
	 */
	showDownload(loaded, total) {
		if (!(total > 0)) return;
		const { start, end } = this.#current;
		const downloaded = start + (end - start) * DOWNLOAD_SHARE;
		this.#current.downloaded = downloaded;
		this.#advance(start, downloaded, loaded / total);
	}

	/**
	 * Stops short of the end, as the plugin still has to load.
	 * @param {number} written files written
	 * @param {number} total files in the archive
	 */
	showWrite(written, total) {
		const { downloaded, end } = this.#current;
		const writtenEnd = downloaded + (end - downloaded) * WRITE_SHARE;
		this.#advance(downloaded, writtenEnd, written / total);
	}

	/**
	 * @param {number} count dependencies to install before the plugin is written
	 */
	planDependencies(count) {
		const { downloaded, end } = this.#plugin;
		this.#dependencySize = (end - downloaded) / (count + 1);
	}

	startDependency() {
		const start = this.#plugin.downloaded;
		this.#current = createPart(start, start + this.#dependencySize);
	}

	finishDependency() {
		this.#plugin.downloaded = this.#current.end;
		this.#current = this.#plugin;
	}

	#advance(from, to, share) {
		const percent = from + (to - from) * Math.min(1, share);
		this.value = Math.max(this.value ?? 0, percent);
	}
}

/** The download takes no part of it until its size is known. */
function createPart(start, end) {
	return { start, downloaded: start, end };
}
