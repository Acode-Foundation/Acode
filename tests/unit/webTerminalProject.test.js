import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Project from "../../platforms/ios/WebTerminal/project.js";
import ProjectStore from "../../platforms/ios/WebTerminal/store.js";

const origin = "http://127.0.0.1:54321";
const control = crypto.randomUUID();
const job = crypto.randomUUID();

beforeEach(() => vi.stubGlobal("location", new URL(origin)));
afterEach(() => vi.unstubAllGlobals());

test("project requests stay on the session's loopback origin", () => {
	const fetch = vi.fn();
	vi.stubGlobal("fetch", fetch);
	const store = new ProjectStore({}, control);
	store.request(job, "sync");
	const [url, options] = fetch.mock.calls[0];
	expect(url.href).toBe(`${origin}/${control}/project/${job}/sync`);
	expect(options.redirect).toBe("error");
	const other = new ProjectStore({}, "/other.example");
	expect(() => other.request(job, "sync")).toThrow();
	expect(() => store.request("../other", "cache")).toThrow();
	expect(() => store.request(job, "unknown")).toThrow();
	vi.stubGlobal("location", new URL("http://other.example:54321"));
	expect(() => store.request(job, "sync")).toThrow();
	expect(fetch).toHaveBeenCalledOnce();
});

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
		control,
		"key",
	);
	const requests = [];
	vi.stubGlobal("fetch", async (url, options) => {
		if (url.pathname.endsWith("/sync")) {
			requests.push(JSON.parse(options.body));
			return Response.json({
				files: { "index.js": btoa("original") },
				versions: { "index.js": "1" },
			});
		}
		return new Response(null, { status: requests.length === 1 ? 500 : 404 });
	});
	await expect(project.open(job, false)).rejects.toThrow(
		"Could not load browser dependencies",
	);
	project.close(job);
	await project.open(crypto.randomUUID(), false);
	expect(requests[1]).toEqual({
		versions: {},
		writes: {},
		mkdir: [],
		rmdir: [],
	});
	expect(new TextDecoder().decode(files.get("/project/index.js"))).toBe(
		"original",
	);
});

test("an interrupted install cannot restore modules under an older lockfile", async () => {
	const disk = new Map();
	const vm = {
		fs: { exists: () => true },
		snapshot: () => new Uint8Array([1, 2, 3]),
		restore: vi.fn(),
	};
	const store = new ProjectStore(vm, control);
	vi.stubGlobal("fetch", async (url, options) => {
		if (options?.body) disk.set(url.pathname, options.body);
		return new Response(disk.get(url.pathname));
	});
	await store.save(job, "modules", "packages", { signature: "original" });
	const { digest } = await (await store.request(job, "manifest")).json();
	expect(await store.restore(job, "cache", "modules", digest)).toBe(true);
	disk.set(`/${control}/project/${job}/cache`, new Uint8Array([4, 5, 6]));
	expect(await store.restore(job, "cache", "modules", digest)).toBe(false);
	expect(vm.restore).toHaveBeenCalledOnce();
});

test("empty project folders exist in the browser runtime", async () => {
	const folders = new Set();
	const project = new Project(
		{
			fs: {
				rm: () => {},
				mkdir: (path) => folders.add(path),
				writeFile: () => {},
				stat: () => ({ size: 1, mtimeMs: 1 }),
			},
		},
		"/project",
		control,
		"key",
	);
	vi.stubGlobal("fetch", async (url) =>
		url.pathname.endsWith("/sync")
			? Response.json({
					files: {},
					versions: {},
					directories: ["data", "data/cache"],
				})
			: new Response(null, { status: 404 }),
	);
	await project.open(job, false);
	expect([...folders]).toEqual([
		"/project",
		"/project/data",
		"/project/data/cache",
	]);
});

test("folder deletions on either side are not undone by the next sync", async () => {
	const folders = new Set();
	const fs = {
		rm: (path) => folders.delete(path),
		mkdir: (path) => folders.add(path),
		writeFile: () => {},
		stat: () => ({ size: 1, mtimeMs: 1 }),
		readdir: (path) =>
			[...folders]
				.filter(
					(folder) =>
						folder.startsWith(path) && !folder.slice(path.length).includes("/"),
				)
				.map((folder) => ({
					name: folder.slice(path.length),
					isDirectory: () => true,
					isFile: () => false,
				})),
	};
	const project = new Project({ fs }, "/project", control, "key");
	let disk = ["dist", "logs"];
	const requests = [];
	vi.stubGlobal("fetch", async (url, options) => {
		if (!url.pathname.endsWith("/sync"))
			return new Response(null, { status: 404 });
		const body = JSON.parse(options.body);
		requests.push(body);
		disk = disk.filter((name) => !body.rmdir.includes(name)).concat(body.mkdir);
		return Response.json({ files: {}, versions: {}, directories: disk });
	});
	await project.open(job, false);
	folders.delete("/project/dist");
	folders.add("/project/out");
	disk = disk.filter((name) => name !== "logs");
	await project.sync(job);
	expect(requests[1]).toMatchObject({ mkdir: ["out"], rmdir: ["dist"] });
	expect(disk).toEqual(["out"]);
	expect([...folders].sort()).toEqual(["/project", "/project/out"]);
});
