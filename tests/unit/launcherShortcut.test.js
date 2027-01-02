import { beforeEach, expect, it, vi } from "vitest";

const pinShortcut = vi.hoisted(() => vi.fn());
const removeFromWidget = vi.hoisted(() => vi.fn(async () => {}));
const updateInWidget = vi.hoisted(() => vi.fn(async () => {}));
const renderIcon = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({ isIOS: true }));
const apps = vi.hoisted(() => new Map());

vi.mock("lib/pinShortcut", () => ({ default: pinShortcut }));
vi.mock("lib/platform", () => ({ default: platform }));
vi.mock("utils/writeOrCreateFile", () => ({ default: async () => "icon" }));
vi.mock("lib/appLauncher", () => ({ default: { get: (id) => apps.get(id) } }));
vi.mock("lib/appLauncher/shortcutIcon", () => ({ default: renderIcon }));
vi.mock("lib/appLauncher/widget", () => ({
	removeFromWidget,
	updateInWidget,
}));
vi.mock("lib/appLauncher/link", () => ({ createLauncherLink: (id) => id }));

const {
	default: addShortcut,
	removeShortcut,
	updateShortcut,
} = await import("lib/appLauncher/shortcut");

String.prototype.hashCode ??= () => "hash";

const blog = { id: "blog", title: "Blog" };
let shortcuts;

beforeEach(() => {
	vi.clearAllMocks();
	platform.isIOS = true;
	apps.clear();
	apps.set("blog", blog);
	shortcuts = new Map();
	vi.stubGlobal("CACHE_STORAGE", "cache");
	vi.stubGlobal("strings", { "launcher:not-found": "gone" });
	vi.stubGlobal("window", {
		system: {
			getShortcutIds: (resolve) => resolve([...shortcuts.keys()]),
			updateFileShortcut(shortcut, resolve) {
				shortcuts.set(shortcut.id, shortcut.label);
				resolve();
			},
			removeShortcut(id, resolve) {
				shortcuts.set(id, "disabled");
				resolve();
			},
		},
	});
});

it("disables the shortcut that it added for an app", async () => {
	const disable = vi.spyOn(window.system, "removeShortcut");
	await addShortcut({ id: "blog", title: "Blog" });
	removeShortcut("blog");
	const [id, , , message] = disable.mock.calls[0];
	expect(id).toBe(pinShortcut.mock.calls[0][0].id);
	expect(message).toBe("gone");
	expect(removeFromWidget).toHaveBeenCalledWith("blog");
});

it("updates only the apps that are on the home screen", async () => {
	platform.isIOS = false;
	await updateShortcut("blog");
	expect(shortcuts.size).toBe(0);
	expect(renderIcon).not.toHaveBeenCalled();
	shortcuts.set("launcher-blog", "disabled");
	apps.set("blog", { ...blog, title: "My blog" });
	await updateShortcut("blog");
	expect(shortcuts.get("launcher-blog")).toBe("My blog");
	expect(updateInWidget).not.toHaveBeenCalled();
});

it("updates the widget on iOS too", async () => {
	await updateShortcut("blog");
	expect(updateInWidget).toHaveBeenCalledWith("blog");
});

it("keeps an app disabled that is deleted while its icon is drawn", async () => {
	platform.isIOS = false;
	shortcuts.set("launcher-blog", "Blog");
	let finishIcon;
	renderIcon.mockReturnValueOnce(
		new Promise((resolve) => {
			finishIcon = resolve;
		}),
	);
	const updating = updateShortcut("blog");
	removeShortcut("blog");
	finishIcon();
	await updating;
	await vi.waitFor(() =>
		expect(shortcuts.get("launcher-blog")).toBe("disabled"),
	);
});
