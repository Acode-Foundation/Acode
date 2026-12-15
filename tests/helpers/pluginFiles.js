import { loadSourceModule } from "./loadSourceModule";

export function pluginStorage(fileSystem, join) {
	const deps = { fileSystem, "utils/Url": { join } };
	return loadSourceModule(
		"src/lib/pluginStorage.js",
		{
			...deps,
			"./pluginArchive": loadSourceModule("src/lib/pluginArchive.js", deps),
		},
		{
			PLUGIN_DIR: "file:///plugins",
			DATA_STORAGE: "file:///",
		},
	);
}

export function filesystem(files, path) {
	const entries = () =>
		Array.from(files).filter(
			([key]) => key === path || key.startsWith(path + "/"),
		);
	const join = (name) => path.replace(/\/$/, "") + "/" + name;
	return {
		exists: async () => files.has(path),
		lsDir: async () =>
			entries().flatMap(([key, value]) => {
				const name = key.slice(path.length + 1);
				return name && !name.includes("/")
					? [{ name, url: key, isDirectory: value === null }]
					: [];
			}),
		createDirectory: async (name) => files.set(join(name), null),
		createFile: async (name, data) => files.set(join(name), data),
		readFile: async () => JSON.parse(files.get(path)),
		delete: async () => {
			for (const [key] of entries()) files.delete(key);
		},
		moveTo: async (target) => {
			const dest = target + "/" + path.split("/").at(-1);
			if (!files.has(path) || files.has(dest)) throw Error("invalid move");
			for (const [key, value] of entries()) {
				files.set(dest + key.slice(path.length), value);
				files.delete(key);
			}
		},
	};
}
