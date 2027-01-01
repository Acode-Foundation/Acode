import { expect, it, vi } from "vitest";

vi.mock("cm/commandRegistry", () => ({}));
vi.mock("components/sidebar", () => ({ default: {} }));
vi.mock("components/terminal/runInTerminal", () => ({ default: vi.fn() }));
const openFile = vi.hoisted(() => vi.fn());
vi.mock("lib/openFile", () => ({ default: openFile }));
vi.mock("lib/openFolder", () => ({ addedFolder: [] }));
vi.mock("lib/appLauncher/project", () => ({ default: vi.fn() }));
vi.mock("native/browser", () => ({ default: {} }));
vi.mock("pages/fileBrowser", () => ({ default: {} }));

const { default: toWebsiteUrl } = await import("lib/appLauncher/websiteUrl");
const { default: runAction } = await import("lib/appLauncher/actions");

it.each([
	["example.com", "https://example.com"],
	["example.com:8080/a", "https://example.com:8080/a"],
	["http://example.com", "http://example.com"],
	["mailto:me@example.com", "mailto:me@example.com"],
	["tel:5551234", "tel:5551234"],
	["tel:911", "tel:911"],
	["localhost:3000", "http://localhost:3000"],
	["192.168.1.5:8080/a", "http://192.168.1.5:8080/a"],
	["localhost.example.com", "https://localhost.example.com"],
])("reads %s as %s", (value, url) => {
	expect(toWebsiteUrl(value)).toBe(url);
});

it.each([
	["content://media.documents/document/12", "single"],
	["content://storage.documents/tree/a%3Ab::a:b/index.html", undefined],
	["file:///storage/emulated/0/index.html", undefined],
])("opens %s in mode %s", async (value, mode) => {
	await runAction({ id: "a", title: "A", action: { type: "file", value } });
	expect(openFile).toHaveBeenLastCalledWith(value, { render: true, mode });
});
