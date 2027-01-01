const KEY_NAME = "launcherLinkKey";

/** The link that opens an app, for shortcuts that Acode makes itself */
export function createLauncherLink(id: string): string {
	return `acode://launcher/open/${encodeURIComponent(id)}/${getLinkKey()}`;
}

/**
 * Websites and other phone apps can open `acode://` links too, but they don't
 * know this key.
 */
export function isOwnLinkKey(key: string | undefined): boolean {
	return Boolean(key) && key === localStorage.getItem(KEY_NAME);
}

function getLinkKey(): string {
	const savedKey = localStorage.getItem(KEY_NAME);
	if (savedKey) return savedKey;
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	const key = [...bytes]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
	localStorage.setItem(KEY_NAME, key);
	return key;
}
