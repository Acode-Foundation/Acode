// @vitest-environment happy-dom

import { animateCollapse } from "components/fileTree/animateToggle";
import {
	animateChildrenLayout,
	animateEntrance,
	animateExit,
	slideFrom,
} from "utils/motion";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const animate = vi.hoisted(() => vi.fn());
vi.mock("motion/mini", () => ({ animate }));

beforeEach(() => {
	animate.mockReset().mockImplementation(() => Promise.resolve());
	vi.stubGlobal("requestAnimationFrame", (callback: () => void) =>
		setTimeout(callback),
	);
	vi.useFakeTimers();
	HTMLElement.prototype.animate = vi.fn();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.className = "";
	document.body.replaceChildren();
});

it("slides the remaining children and pops in the new one, once per frame", () => {
	const $tabs = createRow("a", "b", "c");

	animateChildrenLayout($tabs);
	$tabs.children[0].remove();
	animateChildrenLayout($tabs);
	$tabs.append(createItem("d"));
	expect(animate).not.toHaveBeenCalled();
	vi.runAllTimers();

	expect(getAnimations()).toEqual({
		b: "translate3d(100px, 0px, 0px) scale(1)",
		c: "translate3d(100px, 0px, 0px) scale(1)",
		d: "translate3d(0px, 0px, 0px) scale(0.85)",
	});
});

it("continues an unfinished slide from where the element is", () => {
	const $item = createRow("a").children[0] as HTMLElement;
	$item.style.transform = "translate3d(0px, 30px, 0px)";
	vi.stubGlobal(
		"DOMMatrixReadOnly",
		class {
			m41 = 0;
			m42 = 30;
		},
	);
	slideFrom(new Map([[$item, { x: 0, y: 70 }]]));
	expect(getAnimations()).toEqual({
		a: "translate3d(0px, 100px, 0px) scale(1)",
	});
});

it("does not animate the first children of a list", () => {
	const $tabs = createRow();
	animateChildrenLayout($tabs);
	$tabs.append(createItem("a"));
	vi.runAllTimers();
	expect(animate).not.toHaveBeenCalled();
});

it("leaves no styles behind", async () => {
	const $item = createRow("a").children[0] as HTMLElement;
	animate.mockImplementation(async () => {
		$item.style.opacity = "0";
		$item.style.transform = "translate3d(24px, 0, 0)";
	});
	await animateExit($item, { x: 24 });
	expect($item.getAttribute("style")).toBeFalsy();
});

it("changes everything at once when animations are off", async () => {
	document.body.classList.add("no-animation");
	const $tabs = createRow("a", "b");
	const collapse = vi.fn();

	animateEntrance($tabs, { y: 8 });
	animateChildrenLayout($tabs);
	$tabs.children[0].remove();
	animateCollapse($tabs, collapse);
	await animateExit($tabs);
	vi.runAllTimers();

	expect(collapse).toHaveBeenCalledOnce();
	expect(animate).not.toHaveBeenCalled();
});

it("moves only the visible rows below a collapsed folder, at every level", () => {
	vi.stubGlobal("innerHeight", 200);
	document.body.innerHTML = `
		<ul class="file-tree">
			<div class="list collapsible" id="outer" data-top="0">
				<ul class="file-tree">
					<div class="list collapsible" id="inner" data-top="30"></div>
					<li id="sibling" data-top="60"></li>
				</ul>
			</div>
			<li id="uncle" data-top="90"></li>
			<li id="offscreen" data-top="400"></li>
		</ul>`;
	for (const $row of document.querySelectorAll<HTMLElement>("[id]")) {
		$row.getBoundingClientRect = () =>
			new DOMRect(0, +$row.dataset.top!, 9, 30);
	}
	const $inner = document.getElementById("inner") as HTMLElement;
	animateCollapse($inner, () => {
		$inner.dataset.top = "-40";
	});

	expect(getAnimations()).toEqual({
		sibling: "translate3d(0px, 70px, 0px) scale(1)",
		uncle: "translate3d(0px, 70px, 0px) scale(1)",
	});
});

/** Where each animated element starts. */
function getAnimations() {
	return Object.fromEntries(
		animate.mock.calls.map(([$el, { transform }]) => [$el.id, transform[0]]),
	);
}

function createRow(...ids: string[]) {
	const $row = document.createElement("ul");
	$row.getBoundingClientRect = () => new DOMRect(0, 0, 500, 30);
	$row.append(...ids.map(createItem));
	document.body.append($row);
	return $row;
}

function createItem(id: string) {
	const $item = document.createElement("li");
	$item.id = id;
	$item.getBoundingClientRect = () => {
		const index = [...($item.parentElement?.children ?? [])].indexOf($item);
		return new DOMRect(index * 100, 0, 100, 30);
	};
	return $item;
}
