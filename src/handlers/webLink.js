import customTab from "lib/customTab";

export default async function handleWebLink(value) {
	if (typeof value !== "string") return false;
	let url;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (
		!["http:", "https:"].includes(url.protocol) ||
		url.hostname !== "acode.app"
	) {
		return false;
	}

	const plugin = /^\/plugin\/([\w.-]+)\/?$/.exec(url.pathname);
	if (
		plugin &&
		!url.search &&
		!url.hash &&
		!url.port &&
		!url.username &&
		!url.password
	) {
		const { default: showPlugin } = await import("pages/plugin");
		showPlugin({ id: plugin[1], install: false });
	} else {
		await customTab(url.href);
	}
	return true;
}
