import JSZip from "jszip";

export async function readPluginArchive(bytes, invalidMessage, strict = false) {
	const zip = await JSZip.loadAsync(bytes);
	const manifest = zip.file("plugin.json");
	if (!manifest) throw new Error(invalidMessage);
	const plugin = JSON.parse(await manifest.async("text"));
	if (
		typeof plugin.id !== "string" ||
		!plugin.id ||
		/[\\/%?#:]/.test(plugin.id) ||
		/^\.{1,2}$/.test(plugin.id)
	)
		throw new Error(invalidMessage);
	if (!strict && !zip.file(plugin.main)) plugin.main = "main.js";
	if (!plugin.main || !zip.file(plugin.main)) throw new Error(invalidMessage);
	if (!zip.file(plugin.icon)) plugin.icon = "icon.png";
	if (!zip.file(plugin.readme)) plugin.readme = "readme.md";
	return { zip, plugin };
}
