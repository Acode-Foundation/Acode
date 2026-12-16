// Prepend to Vivari's fetcher and process workers before they isolate the guest globals.
const acodeLookup = (() => {
	const browserFetch = self.fetch.bind(self);
	const { Request, Response, URL, location } = self;
	const endpoint = `/${location.pathname.split("/")[1]}`;
	self.fetch = async (input, options) => {
		const request = new Request(input, options);
		const target = new URL(request.url);
		if (
			target.origin === location.origin ||
			!["http:", "https:"].includes(target.protocol)
		) {
			return browserFetch(request);
		}
		const metadata = {
			url: target.href,
			method: request.method.toUpperCase(),
			headers: Object.fromEntries(request.headers),
		};
		const reply = await browserFetch(endpoint + "/fetch", {
			method: "POST",
			headers: {
				"X-Acode-Request": encodeURIComponent(JSON.stringify(metadata)),
			},
			body: request.body ? await request.arrayBuffer() : undefined,
			signal: request.signal,
			credentials: "omit",
			redirect: "error",
			referrerPolicy: "no-referrer",
		});
		const encoded = reply.headers.get("X-Acode-Response");
		if (!reply.ok || !encoded) throw new TypeError("Network request failed");
		const response = JSON.parse(decodeURIComponent(encoded));
		const empty =
			metadata.method === "HEAD" || [204, 205, 304].includes(response.status);
		return new Response(empty ? null : reply.body, response);
	};
	return async (host, family) => {
		const response = await browserFetch(endpoint + "/dns", {
			method: "POST", body: host, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
		});
		if (response.status === 404) return [];
		if (!response.ok) throw new Error("DNS lookup failed");
		const addresses = await response.json();
		const wanted = { IPv4: 4, IPv6: 6 }[family] ?? family;
		return addresses.filter((item) => !wanted || item.family === wanted);
	};
})();
