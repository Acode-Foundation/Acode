/**
 * Every Acode subdomain is trusted with the account token on HTTPS API calls.
 * Adding a subdomain grants that trust; mirror this rule in AppAuthentication.swift.
 * @param {string | URL} value
 * @param {string} [baseURL]
 * @returns {URL | null}
 */
export default function parseAcodeAPIURL(value, baseURL) {
	try {
		const url = new URL(String(value), baseURL);
		const host = url.hostname;
		if (
			url.protocol !== "https:" ||
			(host !== "acode.app" && !host.endsWith(".acode.app")) ||
			host.startsWith(".") ||
			host.includes("..") ||
			url.port ||
			url.username ||
			url.password ||
			!(url.pathname === "/api" || url.pathname.startsWith("/api/"))
		)
			return null;
		return url;
	} catch {
		return null;
	}
}
