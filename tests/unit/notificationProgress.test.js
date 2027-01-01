// @vitest-environment happy-dom
import DOMPurify from "dompurify";
import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

let frames;

beforeEach(() => {
	frames = [];
});

afterEach(() => document.body.replaceChildren());

it("runs one update loop per visible element when the panel is rendered again", () => {
	const { manager } = setup();
	const progress = vi.fn(() => 10);
	manager.pushNotification(notification({ progress }));
	runFrame();
	for (let i = 0; i < 5; i++) manager.pushNotification({ title: "other" });
	runFrame();
	progress.mockClear();
	runFrame();
	// The panel entry and the toast.
	expect(progress).toHaveBeenCalledTimes(2);
	expect(frames).toHaveLength(2);
});

it("keeps updating the panel while another sidebar tab is open", () => {
	const { manager, $panel } = setup();
	let percent = 10;
	manager.pushNotification(
		notification({
			progress: () => percent,
			progressText: () => `${percent}%`,
		}),
	);
	$panel.remove();
	runFrame();
	percent = 60;
	runFrame();
	const $item = $panel.querySelector(".notification-item");
	expect($item.style.getPropertyValue("--progress")).toBe("60%");
	expect($item.querySelector(".notification-progress-text").textContent).toBe(
		"60%",
	);
});

it("adds a quiet notification to the panel only", () => {
	const { manager, $panel } = setup();
	manager.pushNotification(notification({ toast: false }));
	expect($panel.querySelectorAll(".notification-item")).toHaveLength(1);
	expect(
		document.querySelector(".notification-item-container").children,
	).toHaveLength(0);
});

it("hides an action in the panel's footer while it isn't available", () => {
	const { manager, $panel } = setup();
	let canCancel = true;
	manager.pushNotification(
		notification({ actions: [{ text: "Cancel", visible: () => canCancel }] }),
	);
	runFrame();
	const $action = $panel.querySelector(
		".notification-footer .notification-action",
	);
	expect($action.hidden).toBe(false);
	canCancel = false;
	runFrame();
	expect($action.hidden).toBe(true);
});

it("stops once the notification is closed", async () => {
	const { manager } = setup();
	const pushed = manager.pushNotification(notification());
	runFrame();
	manager.closeNotification(pushed);
	await Promise.resolve();
	runFrame();
	expect(frames).toHaveLength(0);
});

function notification(props) {
	return {
		title: () => "Plugin",
		message: () => "Downloading",
		loading: () => true,
		progress: () => 10,
		...props,
	};
}

function runFrame() {
	for (const frame of frames.splice(0)) frame();
}

function setup() {
	const $panel = tag("div", {
		child: tag("div", { className: "notifications-container" }),
	});
	document.body.append($panel);
	const manager = loadSourceModule(
		"src/lib/notificationManager.js",
		{
			sidebarApps: { get: () => $panel },
			dompurify: DOMPurify,
			"handlers/editorWorkaround": () => {},
			"html-tag-js/ref": Ref,
			motion: { animate: async () => {} },
		},
		{
			strings: new Proxy({}, { get: (target, key) => key }),
			document,
			tag,
			requestAnimationFrame: (frame) => frames.push(frame),
			setInterval: () => 1,
			clearInterval() {},
			setTimeout() {},
		},
	).default;
	manager.init();
	const $toasts = document.querySelector(".notification-item-container");
	$toasts.get = (selector) => $toasts.querySelector(selector);
	return { manager, $panel };
}
