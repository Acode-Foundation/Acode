// @vitest-environment happy-dom

import installSwipeBack from "handlers/swipeBack";
import { animateEntrance } from "utils/motion";
import { beforeEach, expect, it, vi } from "vitest";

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

it("takes a page over from its entrance", async () => {
	const $page = document.createElement("wc-page");
	document.body.append($page);
	installSwipeBack();

	animateEntrance($page, { x: 24 });
	expect(running).not.toHaveLength(0);
	touch($page, "touchstart", 5);
	touch($page, "touchmove", 45);

	for (const animation of [...running]) animation.onfinish?.();
	await new Promise((resolve) => setTimeout(resolve));
	expect(running).toHaveLength(0);
	expect($page.style.transform).toBe("translate3d(40px, 0, 0)");
});

function touch($target: HTMLElement, type: string, clientX: number) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	const touches = [{ identifier: 1, clientX, clientY: 100 }];
	$target.dispatchEvent(Object.assign(event, { touches }));
}
