// @vitest-environment happy-dom
import actionStack from "lib/actionStack";
import closePages from "utils/closePages";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("dialogs/confirm", () => ({ default: vi.fn() }));
vi.mock("lib/platform", () => ({ default: { appExit: true } }));
vi.mock("lib/settings", () => ({ default: { value: {} } }));

const exitApp = vi.fn();
let closed;

beforeEach(() => {
	actionStack.setMark();
	closed = [];
	vi.stubGlobal("navigator", { app: { exitApp } });
	document.body.append(createPage("primary"));
});

afterEach(() => {
	actionStack.unfreeze();
	actionStack.clearFromMark();
	document.body.replaceChildren();
	expect(exitApp).not.toHaveBeenCalled();
	vi.unstubAllGlobals();
});

it("goes back through every open page until the editor shows", async () => {
	openPage("settings");
	openPage("plugins");
	await closePages();
	expect(closed).toEqual(["plugins", "settings"]);
	expect(actionStack.length).toBe(0);
});

it("waits for a loading dialog, which blocks going back, to close", async () => {
	openPage("plugin");
	actionStack.freeze();
	const closing = closePages();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(closed).toEqual([]);
	actionStack.unfreeze();
	await closing;
	expect(closed).toEqual(["plugin"]);
});

it("skips the steps inside a page, such as opened folders", async () => {
	openPage("file browser");
	const goUp = vi.fn();
	actionStack.push({ id: "folder", action: goUp, isStep: true });
	actionStack.push({ id: "subfolder", action: goUp, isStep: true });
	await closePages();
	expect(goUp).not.toHaveBeenCalled();
	expect(closed).toEqual(["file browser"]);
});

it("leaves a mode of the page, such as its search, before closing it", async () => {
	openPage("plugins");
	const leaveSearch = vi.fn();
	actionStack.push({ id: "search", action: leaveSearch });
	expect(await closePages()).toBe(true);
	expect(leaveSearch).toHaveBeenCalledOnce();
	expect(closed).toEqual(["plugins"]);
});

it.each([
	"prompt",
	"reviews-container",
])("keeps an open form (%s) and the page behind it", async (className) => {
	openPage("file browser");
	const cancel = vi.fn();
	actionStack.push({ id: "prompt", action: cancel });
	const $prompt = document.createElement("form");
	$prompt.className = className;
	document.body.append($prompt);
	expect(await closePages()).toBe(false);
	expect(cancel).not.toHaveBeenCalled();
	expect(closed).toEqual([]);
});

it("waits for a loading dialog that appears while a page closes", async () => {
	openPage("settings");
	openPage("file browser");
	const closing = closePages();
	await Promise.resolve();
	await Promise.resolve();
	actionStack.freeze();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(closed).toEqual(["file browser"]);
	actionStack.unfreeze();
	expect(await closing).toBe(true);
	expect(closed).toEqual(["file browser", "settings"]);
});

it("does not wait forever for a page whose close listener throws", async () => {
	vi.useFakeTimers();
	try {
		openPage("broken");
		document.querySelector("wc-page:last-child").on = () => {};
		const closing = closePages();
		await vi.advanceTimersByTimeAsync(1000);
		expect(await closing).toBe(true);
	} finally {
		vi.useRealTimers();
	}
});

it("stops at a page that asks about unsaved changes", async () => {
	openPage("settings");
	const $theme = createPage();
	document.body.append($theme);
	const askFirst = () => {
		actionStack.push({ id: "theme", action: askFirst });
		actionStack.push({ id: "confirm", action: () => {} });
	};
	actionStack.push({ id: "theme", action: askFirst });
	expect(await closePages()).toBe(false);
	expect(closed).toEqual([]);
	expect($theme.isConnected).toBe(true);
});

it("never goes back with an empty stack, which would exit the app", async () => {
	document.body.append(createPage());
	expect(await closePages()).toBe(false);
	expect(exitApp).not.toHaveBeenCalled();
});

function openPage(name) {
	const $page = createPage();
	document.body.append($page);
	actionStack.push({
		id: name,
		action() {
			$page.hiding = true;
			setTimeout(() => {
				$page.remove();
				closed.push(name);
				$page.onhidden?.();
			});
		},
	});
}

function createPage(className = "") {
	const $page = document.createElement("wc-page");
	$page.className = className;
	$page.on = (event, listener) => ($page.onhidden = listener);
	return $page;
}
