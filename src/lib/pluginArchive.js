import fsOperation from "fileSystem";
import Url from "utils/Url";

export async function extractPlugin({ zip, plugin }, directory) {
	const skipped = new Set();
	const files = Object.values(zip.files);
	for (let index = 0; index < files.length; index += 2) {
		const batch = files.slice(index, index + 2);
		const results = await Promise.allSettled(batch.map(writeEntry));
		const failed = results.find((result) => result.status === "rejected");
		if (failed) throw failed.reason;
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	return skipped;

	async function writeEntry(entry) {
		const name = entry.name.replace(/\\/g, "/");
		const absolute = /^(?:\/|[a-z]:\/)/i.test(name);
		const parts = name.split("/").filter((part) => part && part !== ".");
		const safe = [];
		for (const part of parts) {
			if (part === "..") safe.pop();
			else safe.push(part);
		}
		const path = safe.join("/");
		if (absolute || /^[a-z]+:\/\//i.test(name)) {
			skipped.add(name);
			return;
		}
		if (!path) return;
		const folder = entry.dir || name.endsWith("/");
		const filename = folder ? "" : safe.pop();
		let parent = directory;
		for (const part of safe) {
			const child = Url.join(parent, part);
			if (!(await fsOperation(child).exists())) {
				try {
					await fsOperation(parent).createDirectory(part);
				} catch (error) {
					if (!(await fsOperation(child).exists())) throw error;
				}
			}
			parent = child;
		}
		if (!filename) return;
		const data =
			path === "plugin.json"
				? JSON.stringify(plugin)
				: await entry.async("arraybuffer");
		await fsOperation(parent).createFile(filename, data);
	}
}
