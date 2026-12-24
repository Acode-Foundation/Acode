(() => {
	if (window !== window.top || window.acodeDownloads) return;

	const RETENTION_MS = 10000;
	const CHUNK_SIZE = 512 * 1024;
	const bridge = window.AcodeDownloadBridge;
	const blobs = new Map();
	const names = new Map();
	const claims = new Map();
	const { createObjectURL, revokeObjectURL } = URL;
	const { click, dispatchEvent } = HTMLAnchorElement.prototype;

	URL.createObjectURL = (source) => {
		const url = createObjectURL.call(URL, source);
		if (source instanceof Blob) blobs.set(url, source);
		return url;
	};

	// Pages usually revoke the URL right after the click, before Android reports
	// the download, so the blob has to outlive its URL.
	URL.revokeObjectURL = (url) => {
		revokeObjectURL.call(URL, url);
		setTimeout(() => blobs.delete(url), RETENTION_MS);
	};

	// Anchors that are not in the document never reach the window listener.
	HTMLAnchorElement.prototype.click = function () {
		rememberName(this);
		return click.call(this);
	};
	HTMLAnchorElement.prototype.dispatchEvent = function (event) {
		if (event?.type === "click") rememberName(this);
		return dispatchEvent.call(this, event);
	};

	window.addEventListener(
		"click",
		(event) => {
			const anchor = event
				.composedPath()
				.find((node) => node instanceof HTMLAnchorElement);
			if (!anchor) return;
			rememberName(anchor);
			// The page's own click handler may still set href and download.
			setTimeout(() => rememberName(anchor));
		},
		true,
	);

	Object.defineProperty(window, "acodeDownloads", {
		value: Object.freeze({ claim, send, release }),
	});

	function rememberName(anchor) {
		const { href, download } = anchor;
		if (!download || !/^(blob|data):/.test(href)) return;
		names.set(href, download);
		setTimeout(() => names.delete(href), RETENTION_MS);
	}

	function claim(token, url) {
		const blob = findBlob(url);
		blob.catch(() => {});
		claims.set(token, blob);
		return names.get(url) ?? "";
	}

	async function findBlob(url) {
		if (blobs.has(url)) return blobs.get(url);
		if (url.startsWith("data:")) return decodeDataUrl(url);
		const response = await fetch(url);
		return response.blob();
	}

	// A page's connect-src policy can block fetching data: URLs.
	function decodeDataUrl(url) {
		const [content] = url.split("#", 1);
		const comma = content.indexOf(",");
		const isBase64 = /;\s*base64$/i.test(content.slice(0, comma));
		const body = unescape(content.slice(comma + 1));
		const binary = isBase64 ? atob(body) : body;
		return new Blob([Uint8Array.from(binary, (char) => char.charCodeAt(0))]);
	}

	async function send(token) {
		try {
			const blob = await claims.get(token);
			for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
				const chunk = await toBase64(blob.slice(offset, offset + CHUNK_SIZE));
				if (!bridge.write(token, chunk)) return;
			}
			bridge.finish(token);
		} catch (error) {
			console.error("Download failed", error);
			bridge.fail(token);
		} finally {
			release(token);
		}
	}

	function release(token) {
		claims.delete(token);
	}

	function toBase64(blob) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result.split(",", 2)[1]);
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
	}
})();
