const SCHEME = /^(?:tel|sms):|^[a-z][a-z\d+.-]*:(?!\d{1,5}(?:[/?#]|$))/i;
/** Served without a certificate, such as by a dev server */
const LOCAL_HOST = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?=[:/?#]|$)/i;

/** Lets a website be typed without its scheme */
export default function toWebsiteUrl(value: string): string {
	const url = value.trim();
	if (SCHEME.test(url)) return url;
	return `${LOCAL_HOST.test(url) ? "http" : "https"}://${url}`;
}

export function isWebsite(value: string): boolean {
	try {
		return /^https?:$/.test(new URL(toWebsiteUrl(value)).protocol);
	} catch {
		return false;
	}
}
