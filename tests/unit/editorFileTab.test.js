// @vitest-environment happy-dom

import startDrag from "handlers/editorFileTab";
import openTabContextMenu from "handlers/tabContextMenu";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("handlers/tabContextMenu", () => ({ default: vi.fn() }));
vi.mock("lib/settings", () => ({ default: { value: {} } }));
vi.mock("lib/config", () => ({ default: {} }));
vi.mock("motion", () => ({ animate: () => Promise.resolve() }));

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it.each([
	["appbackground", false],
	["appbackground", true],
	["touchcancel", false],
	["touchcancel", true],
	["pointercancel", false],
	["pointercancel", true],
])("cancels a tab drag on %s (moved: %s)", (event, moved) => {
	const { list, first, tab, file } = setupTabs();
	startDrag({ target: tab });
	if (moved) {
		document.dispatchEvent(new MouseEvent("mousemove", { clientX: -20 }));
		expect(list.firstChild).toBe(tab);
	}
	document.dispatchEvent(new Event(event));
	expect(list.firstChild).toBe(first);
	expect(document.querySelector(".drag")).toBeNull();
	expect(tab.style.opacity).toBe("");
	expect(openTabContextMenu).not.toHaveBeenCalled();
	startDrag({ target: tab });
	document.dispatchEvent(new Event("touchend"));
	expect(openTabContextMenu).toHaveBeenCalledExactlyOnceWith(file);
});

it.each([
	["touch", "touchend", 0],
	["mouse", "mouseup", 2],
])("releases a %s press on pointerup even if %s never bubbles", (pointerType, release, button) => {
	const { tab, file } = setupTabs();
	startDrag({ target: tab });
	document.dispatchEvent(
		new PointerEvent("pointerup", { pointerType, button }),
	);
	expect(document.querySelector(".drag")).toBeNull();
	expect(openTabContextMenu).toHaveBeenCalledWith(file);
	document.dispatchEvent(new Event(release));
	expect(openTabContextMenu).toHaveBeenCalledExactlyOnceWith(file);
});

it("commits a touch reorder on pointerup", async () => {
	const { tab, file } = setupTabs();
	startDrag({ target: tab });
	document.dispatchEvent(
		new TouchEvent("touchmove", {
			touches: [
				new Touch({ identifier: 1, target: tab, clientX: -20, clientY: 0 }),
			],
		}),
	);
	document.dispatchEvent(
		new PointerEvent("pointerup", { pointerType: "touch", clientX: -20 }),
	);
	expect(editorManager.files[0]).toBe(file);
	expect(openTabContextMenu).not.toHaveBeenCalled();
	await Promise.resolve();
	expect(document.querySelector(".drag")).toBeNull();
});

function setupTabs() {
	const list = document.createElement("ul");
	list.className = "open-file-list";
	const first = document.createElement("li");
	const tab = document.createElement("li");
	first.className = "tile";
	tab.className = "tile";
	list.append(first, tab);
	document.body.append(list);
	const file = { tab };
	vi.stubGlobal("app", document.body);
	vi.stubGlobal("editorManager", {
		files: [{ tab: first }, file],
		activeFile: file,
	});
	vi.spyOn(document, "elementFromPoint").mockReturnValue(first);
	return { list, first, tab, file };
}
