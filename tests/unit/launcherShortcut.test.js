import { expect, it, vi } from "vitest";

const pinShortcut = vi.hoisted(() => vi.fn());
const removeFromWidget = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("lib/pinShortcut", () => ({ default: pinShortcut }));
vi.mock("lib/platform", () => ({ default: { isIOS: true } }));
vi.mock("utils/writeOrCreateFile", () => ({ default: vi.fn() }));
vi.mock("lib/appLauncher/shortcutIcon", () => ({ default: vi.fn() }));
vi.mock("lib/appLauncher/widget", () => ({ removeFromWidget }));
vi.mock("lib/appLauncher/link", () => ({ createLauncherLink: (id) => id }));

const { default: addShortcut, removeShortcut } = await import(
	"lib/appLauncher/shortcut"
);

it("disables the shortcut that it added for an app", async () => {
	const disable = vi.fn();
	vi.stubGlobal("strings", { "launcher:not-found": "gone" });
	vi.stubGlobal("window", { system: { removeShortcut: disable } });
	await addShortcut({ id: "blog", title: "Blog" });
	removeShortcut("blog");
	const [id, , , message] = disable.mock.calls[0];
	expect(id).toBe(pinShortcut.mock.calls[0][0].id);
	expect(message).toBe("gone");
	expect(removeFromWidget).toHaveBeenCalledWith("blog");
});
