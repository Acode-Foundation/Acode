// @vitest-environment happy-dom

import installSwipeBack from "handlers/swipeBack";
import { animateEntrance, animateExit } from "utils/motion";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("lib/actionStack", () => ({ default: { pop: vi.fn() } }));
vi.mock("lib/startAd", () => ({
	BANNER_SUPPRESSION_REASON: {},
	setBannerSuppressed: vi.fn(),
}));

let running: FakeAnimation[] = [];

class FakeAnimation {
	playState = "running";
	onfinish?: () => void;

	cancel() {
		this.playState = "idle";
		running = running.filter((animation) => animation !== this);
	}
}

beforeEach(() => {
	running = [];
	vi.stubGlobal("TouchEvent", Event);
	// motion tells elements from selectors with this.
	vi.stubGlobal("EventTarget", Element);
	HTMLElement.prototype.animate = () => {
		const animation = new FakeAnimation();
		running.push(animation);
		return animation as unknown as Animation;
	};
	HTMLElement.prototype.getAnimations = () => running as unknown as Animation[];
});

afterEach(async () => {
	// A second finger ends the swipe a test left running.
	touch(document.body, "touchstart", 5, 45);
	await nextTask();
	document.body.replaceChildren();
});

it("takes a page over from its entrance", async () => {
	const $page = document.createElement("wc-page");
	document.body.append($page);
	installSwipeBack();

	animateEntrance($page, { x: 24 });
	expect(running).not.toHaveLength(0);
	touch($page, "touchstart", 5);
	touch($page, "touchmove", 45);

	await finishAnimations();
	expect(running).toHaveLength(0);
	expect($page.style.transform).toBe("translate3d(40px, 0, 0)");
});

it("lets a page that closes under the finger finish its exit", async () => {
	const $page = document.createElement("wc-page");
	document.body.append($page);
	installSwipeBack();

	touch($page, "touchstart", 5);
	Object.assign($page, { hiding: true });
	animateExit($page, { x: 24 }).then(() => $page.remove());
	expect(running).not.toHaveLength(0);
	touch($page, "touchmove", 45);

	await finishAnimations();
	expect($page.isConnected).toBe(false);
});

async function finishAnimations() {
	for (const animation of [...running]) animation.onfinish?.();
	await nextTask();
}

function nextTask() {
	return new Promise((resolve) => setTimeout(resolve));
}

function touch($target: HTMLElement, type: string, ...fingers: number[]) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	const touches = fingers.map((clientX, index) => ({
		identifier: index + 1,
		clientX,
		clientY: 100,
	}));
	$target.dispatchEvent(Object.assign(event, { touches }));
}
