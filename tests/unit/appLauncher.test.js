import { beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map());
const runAction = vi.hoisted(() => vi.fn());
const failRead = vi.hoisted(() => vi.fn());
const updateShortcut = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("fileSystem", () => ({
	default: (url) => ({
		exists: async () => files.has(url),
		readFile: async () => {
			const error = failRead();
			if (error) throw error;
			return files.get(url);
		},
		writeFile: async (content) => void files.set(url, content),
		createFile: async (name, content) =>
			void files.set(`${url}/${name}`, content),
	}),
}));
vi.mock("utils/Url", () => ({
	default: { join: (...parts) => parts.join("/") },
}));
vi.mock("utils/helpers", () => ({
	default: {
		parseJSON(json) {
			try {
				return JSON.parse(json);
			} catch {
				return null;
			}
		},
	},
}));
vi.mock("lib/appLauncher/actions", () => ({ default: runAction }));
vi.mock("lib/appLauncher/shortcut", () => ({ updateShortcut }));

const FILE = "data/.app-launcher.json";
const userApp = {
	id: "blog",
	title: "Blog",
	action: { type: "website", value: "example.com" },
};
let appLauncher;

beforeEach(async () => {
	vi.resetModules();
	vi.clearAllMocks();
	files.clear();
	vi.stubGlobal("DATA_STORAGE", "data");
	vi.stubGlobal("strings", {});
	appLauncher = (await import("lib/appLauncher")).default;
});

describe("plugin apps", () => {
	it("lists, launches and removes an app a plugin added", async () => {
		const onclick = vi.fn();
		const onChange = vi.fn();
		appLauncher.onChange(onChange);

		appLauncher.add({ id: "github", title: "GitHub", icon: "github", onclick });
		await appLauncher.launch(appLauncher.get("github"));
		expect(onclick).toHaveBeenCalledOnce();

		appLauncher.remove("github");
		expect(appLauncher.apps).toEqual([]);
		expect(onChange).toHaveBeenCalledTimes(2);
	});

	it("replaces an app when its plugin loads again", () => {
		appLauncher.add({ id: "github", title: "Old", onclick() {} });
		appLauncher.add({ id: "github", title: "New", onclick() {} });
		expect(appLauncher.apps.map(({ title }) => title)).toEqual(["New"]);
	});

	it("rejects an app that can't be shown or opened", () => {
		expect(() => appLauncher.add({ title: "A", onclick() {} })).toThrow("id");
		expect(() => appLauncher.add({ id: "a", onclick() {} })).toThrow("title");
		expect(() => appLauncher.add({ id: "a", title: "A" })).toThrow("onclick");
	});
});

describe("apps of a plugin", () => {
	it("go away together when it is unloaded, and no others do", () => {
		const onclick = () => {};
		appLauncher.add({ id: "a", title: "A", onclick }, "plugin");
		appLauncher.add({ id: "b", title: "B", onclick }, "plugin");
		appLauncher.add({ id: "c", title: "C", onclick }, "other");
		appLauncher.removeByPlugin("plugin");
		expect(appLauncher.apps.map(({ id }) => id)).toEqual(["c"]);
	});

	it("can't claim to belong to another plugin", () => {
		const app = { id: "a", title: "A", pluginId: "other", onclick() {} };
		appLauncher.add(app, "plugin");
		expect(appLauncher.getByPlugin("other")).toEqual([]);
		expect(appLauncher.getByPlugin("plugin")).toHaveLength(1);
	});
});

describe("example apps", () => {
	beforeEach(() => {
		vi.stubGlobal("strings", {
			documentation: "Documentation",
			terminal: "Terminal",
			"change theme": "Change theme",
		});
	});

	it("are there at first, and stay away once the user deleted them", async () => {
		await appLauncher.load();
		const ids = appLauncher.apps.map(({ id }) => id);
		expect(ids.length).toBeGreaterThan(1);
		await appLauncher.deleteUserApp(ids[0]);
		expect(await loadAfterRestart()).toEqual(ids.slice(1));
		for (const id of ids) await appLauncher.deleteUserApp(id);
		expect(await loadAfterRestart()).toEqual([]);
	});

	it("come back neither after an edit nor beside the user's own apps", async () => {
		await appLauncher.load();
		const [example] = appLauncher.apps;
		await appLauncher.saveUserApps({ ...example, title: "Mine" }, userApp);
		const ids = appLauncher.apps.map(({ id }) => id);
		expect(await loadAfterRestart()).toEqual(ids);
		expect(ids.filter((id) => id === example.id)).toHaveLength(1);
	});

	it("stay away on a new install if the restored backup lacks them", async () => {
		await appLauncher.load();
		await appLauncher.restoreUserApps(userApp);
		expect(await loadAfterRestart()).toEqual(["blog"]);
	});

	it("go away for a backup of a user who deleted every app", async () => {
		await appLauncher.load();
		await appLauncher.restoreUserApps();
		expect(await loadAfterRestart()).toEqual([]);
	});
});

async function loadAfterRestart() {
	vi.resetModules();
	const { default: restarted } = await import("lib/appLauncher");
	await restarted.load();
	return restarted.apps.map(({ id }) => id);
}

describe("user apps", () => {
	it("keeps them after a restart, but not the plugins' apps", async () => {
		appLauncher.add({ id: "github", title: "GitHub", onclick() {} });
		await appLauncher.saveUserApps(userApp);

		vi.resetModules();
		const { default: restarted } = await import("lib/appLauncher");
		await restarted.load();
		expect(restarted.apps).toEqual([userApp]);
	});

	it("runs the action, edits in place and deletes", async () => {
		await appLauncher.saveUserApps(userApp);
		await appLauncher.saveUserApps({ ...userApp, id: "other" });
		await appLauncher.saveUserApps({ ...userApp, title: "My blog" });
		expect(appLauncher.apps.map(({ title }) => title)).toEqual([
			"My blog",
			"Blog",
		]);

		await appLauncher.launch(appLauncher.get("other"));
		expect(runAction).toHaveBeenCalledWith({ ...userApp, id: "other" });

		await appLauncher.deleteUserApp("blog");
		expect(JSON.parse(files.get(FILE)).map(({ id }) => id)).toEqual(["other"]);
	});

	it("stay when a backup is restored", async () => {
		await appLauncher.saveUserApps(userApp);
		await appLauncher.restoreUserApps({ ...userApp, id: "other" });
		expect(appLauncher.apps.map(({ id }) => id)).toEqual(["blog", "other"]);
	});

	it("keeps both of two apps saved at once", async () => {
		await Promise.all([
			appLauncher.saveUserApps(userApp),
			appLauncher.saveUserApps({ ...userApp, id: "other" }),
		]);
		expect(JSON.parse(files.get(FILE))).toHaveLength(2);
	});

	it("keeps a copy of a damaged file and starts over", async () => {
		files.set(FILE, "{broken");
		await appLauncher.load();
		await appLauncher.saveUserApps(userApp);
		expect(files.get("data/.app-launcher.damaged.json")).toBe("{broken");
		expect(JSON.parse(files.get(FILE))).toEqual([userApp]);
	});

	it("leaves out damaged apps and keeps a copy of the file", async () => {
		const content = JSON.stringify([null, userApp, { id: "a", title: "A" }]);
		files.set(FILE, content);
		await appLauncher.load();
		expect(appLauncher.apps).toEqual([userApp]);
		expect(files.get("data/.app-launcher.damaged.json")).toBe(content);
	});

	it("doesn't overwrite saved apps it couldn't read", async () => {
		files.set(FILE, "[]");
		failRead.mockReturnValueOnce(new Error("Permission denied"));
		await expect(appLauncher.load()).rejects.toThrow();
		await expect(appLauncher.saveUserApps(userApp)).rejects.toThrow();
		expect(files.get(FILE)).toBe("[]");
	});
});

it("shows a saved app's changes on the home screen", async () => {
	await appLauncher.saveUserApps(userApp);
	await vi.waitFor(() => expect(updateShortcut).toHaveBeenCalledWith("blog"));
});

it("shows a plugin's new title and icon on the home screen", async () => {
	appLauncher.add({ id: "github", title: "GitHub", onclick() {} }, "plugin");
	await vi.waitFor(() => expect(updateShortcut).toHaveBeenCalledWith("github"));
});
