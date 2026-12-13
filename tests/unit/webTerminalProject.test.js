import { expect, test, vi } from "vitest";
import Project from "../../platforms/ios/WebTerminal/project.js";
import ProjectStore from "../../platforms/ios/WebTerminal/store.js";

test("retrying a failed dependency restore cannot delete the project's files", async () => {
	const files = new Map();
	const project = new Project(
		{
			fs: {
				rm: () => files.clear(),
				mkdir: () => {},
				exists: (path) => files.has(path),
				writeFile: (path, data) => files.set(path, data),
				stat: (path) => ({ size: files.get(path).length, mtimeMs: 1 }),
				readdir: () => [],
			},
		},
		"/project",
		"control",
		"key",
	);
	const requests = [];
	vi.stubGlobal("fetch", async (url, options) => {
		if (url.endsWith("/sync")) {
			requests.push(JSON.parse(options.body));
			return Response.json({
				files: { "index.js": btoa("original") },
				versions: { "index.js": "1" },
			});
		}
		return new Response(null, { status: requests.length === 1 ? 500 : 404 });
	});
	try {
		await expect(project.open("first", false)).rejects.toThrow(
			"Could not load browser dependencies",
		);
		project.close("first");
		await project.open("retry", false);
		expect(requests[1]).toEqual({ versions: {}, writes: {} });
		expect(new TextDecoder().decode(files.get("/project/index.js"))).toBe(
			"original",
		);
	} finally {
		vi.unstubAllGlobals();
	}
});

test("an interrupted install cannot restore modules under an older lockfile", async () => {
	const disk = new Map();
	const vm = {
		fs: { exists: () => true },
		snapshot: () => new Uint8Array([1, 2, 3]),
		restore: vi.fn(),
	};
	const store = new ProjectStore(vm, "control");
	vi.stubGlobal("fetch", async (url, options) => {
		if (options?.body) disk.set(url, options.body);
		return new Response(disk.get(url));
	});
	try {
		await store.save("job", "modules", "packages", { signature: "original" });
		const { digest } = await new Response(
			disk.get(store.url("job", "manifest")),
		).json();
		expect(await store.restore("job", "cache", "modules", digest)).toBe(true);
		disk.set(store.url("job", "cache"), new Uint8Array([4, 5, 6]));
		expect(await store.restore("job", "cache", "modules", digest)).toBe(false);
		expect(vm.restore).toHaveBeenCalledOnce();
	} finally {
		vi.unstubAllGlobals();
	}
});
