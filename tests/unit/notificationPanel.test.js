// @vitest-environment happy-dom

import tag from "html-tag-js";
import Ref from "html-tag-js/ref";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSourceModule } from "../helpers/loadSourceModule";

let manager;
let animate;
let finishAnimations;
let $panel;
let $list;

beforeEach(() => {
	HTMLElement.prototype.get = HTMLElement.prototype.querySelector;
	document.body.className = "";
	$panel = tag("div", { className: "container notifications" });
	$list = tag("div", { className: "notifications-container" });
	$panel.append($list);
	const $sidebar = tag("div", { id: "sidebar" });
	$sidebar.activated = true;
	$sidebar.append($panel);
	document.body.replaceChildren($sidebar);

	const pendingAnimations = [];
	animate = vi.fn(
		() => new Promise((resolve) => pendingAnimations.push(resolve)),
	);
	finishAnimations = async () => {
		for (const finish of pendingAnimations.splice(0)) finish();
		await new Promise((resolve) => setTimeout(resolve));
	};

	({ default: manager } = loadSourceModule(
		"src/lib/notificationManager.js",
		{
			sidebarApps: { get: () => $panel },
			dompurify: { sanitize: (text) => text },
			"handlers/editorWorkaround": () => {},
			"html-tag-js/ref": Ref,
			motion: { animate },
		},
		{
			tag,
			document,
			getComputedStyle: () => ({ opacity: "1", height: "70px" }),
			setInterval: () => 1,
			clearInterval: () => {},
			strings: {
				close: "Close",
				remove: "Remove",
				"just now": "Just now",
				no_unread_notifications: "No unread notifications",
			},
		},
	));
	manager.init();
});

describe("notification panel", () => {
	it("animates only the deleted notification", async () => {
		push("first");
		push("second");
		push("third");
		await finishAnimations();
		animate.mockClear();
		const [third, second, first] = items();

		second.querySelector(".notification-close").click();

		const animated = animate.mock.calls.map(([$element]) => $element);
		expect(animated).toEqual([second]);
		await finishAnimations();
		expect(items()).toEqual([third, first]);
	});

	it("does not run the notification action when it is deleted", () => {
		const action = vi.fn();
		push("clickable", { action });
		const [$item] = items();

		$item.querySelector(".notification-close").click();
		expect(action).not.toHaveBeenCalled();
	});

	it("deletes at once when animations are off or the panel is hidden", async () => {
		push("first");
		push("second");
		await finishAnimations();
		animate.mockClear();

		document.body.classList.add("no-animation");
		items()[0].querySelector(".notification-close").click();
		await finishAnimations();
		expect(items()).toHaveLength(1);

		document.body.classList.remove("no-animation");
		document.querySelector("#sidebar").activated = false;
		manager.closeNotification(manager.notifications[0]);
		await finishAnimations();
		expect(items()).toHaveLength(0);

		const animated = animate.mock.calls.map(([$element]) => $element);
		expect(animated.some(($element) => $list.contains($element))).toBe(false);
	});

	it("fades with numeric opacity, which motion needs to animate it", async () => {
		push("first");
		const [$item] = items();
		const [, opening] = animate.mock.calls.find(
			([$element]) => $element === $item,
		);
		expect(opening.opacity).toEqual([0, 1]);
		await finishAnimations();
		animate.mockClear();

		$item.querySelector(".notification-close").click();
		const [[, closing]] = animate.mock.calls;
		expect(closing.opacity).toEqual([1, 0]);
	});

	it("shows a notification whose actions are not a list", () => {
		push("first", { actions: "invalid" });

		expect(items()).toHaveLength(1);
		expect($list.querySelector(".notification-action")).toBeNull();
	});

	it("drops the oldest notification past the limit", () => {
		for (let i = 0; i <= manager.MAX_NOTIFICATIONS; i++) push(`item ${i}`);

		const titles = items().map(
			($item) => $item.querySelector(".notification-title").textContent,
		);
		expect(titles).toHaveLength(manager.MAX_NOTIFICATIONS);
		expect(titles[0]).toBe(`item ${manager.MAX_NOTIFICATIONS}`);
		expect(titles).not.toContain("item 0");
	});

	it("marks the panel empty until there is a notification", async () => {
		expect($panel.classList.contains("empty")).toBe(true);
		expect($list.querySelectorAll(".empty-state")).toHaveLength(1);

		push("first");
		expect($panel.classList.contains("empty")).toBe(false);

		manager.clearAll();
		expect(items()).toHaveLength(0);
		expect($panel.classList.contains("empty")).toBe(true);
		expect($list.querySelectorAll(".empty-state")).toHaveLength(1);
	});
});

function push(title, options) {
	manager.pushNotification({ title, message: "Message", ...options });
}

function items() {
	return [...$list.querySelectorAll(".notification-item")];
}
