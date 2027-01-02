// @vitest-environment happy-dom

import {
	animateCollapse,
	animateExpand,
} from "components/fileTree/animateToggle";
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
	placeRows();
	const $inner = document.getElementById("inner") as HTMLElement;
	animateCollapse($inner, () => {
		$inner.dataset.top = "-40";
	});

	expect(getAnimations()).toEqual({
		sibling: "translate3d(0px, 70px, 0px) scale(1)",
		uncle: "translate3d(0px, 70px, 0px) scale(1)",
	});
});

it("slides the rows that an expanded folder pushes off the screen", () => {
	const { $folder, $content } = createExpandedFolder(150);
	animateExpand($folder, $content);

	expect(getSlides()).toEqual({
		staying: [-150, 0],
		leaving: [-150, 0],
	});
});

it("slides rows out in step with a folder taller than the screen", () => {
	const { $folder, $content } = createExpandedFolder(1000);
	animateExpand($folder, $content);

	expect(getSlides()).toEqual({
		staying: [-1000, -800],
		leaving: [-1000, -800],
	});
	expect(animate).toHaveBeenCalledWith(
		$content,
		{ clipPath: ["inset(0px 0px 1000px 0px)", "inset(0px 0px 800px 0px)"] },
		expect.anything(),
	);
});

it("ends visible rows in place below a tall folder scrolled past", () => {
	const { $folder, $content } = createExpandedFolder(1000, -900);
	animateExpand($folder, $content);

	expect(getSlides()).toEqual({ staying: [-200, 0] });
});

it("pulls rows up from where they are when a tall folder closes again", () => {
	const { $folder } = createExpandedFolder(1000);
	const $row = document.getElementById("staying") as HTMLElement;
	$folder.dataset.top = "1000";
	// 100px into the slide that the expand started.
	$row.dataset.top = "130";
	$row.style.transform = "translate3d(0px, -900px, 0px)";
	vi.stubGlobal(
		"DOMMatrixReadOnly",
		class {
			m41 = 0;
			m42 = -900;
		},
	);
	animateCollapse($folder, () => {
		$folder.dataset.top = "0";
		$row.dataset.top = "-870";
	});

	expect(getSlides()).toEqual({ staying: [100, 0] });
});

/** Where each animated element starts. */
function getAnimations() {
	return Object.fromEntries(
		animate.mock.calls.map(([$el, { transform }]) => [$el.id, transform[0]]),
	);
}

/** The vertical start and end of each element that slides. */
function getSlides() {
	return Object.fromEntries(
		animate.mock.calls
			.filter(([, { transform }]) => transform)
			.map(([$el, { transform }]) => [
				$el.id,
				transform.map((value: string) =>
					Number.parseFloat(value.split(",")[1]),
				),
			]),
	);
}

/** A folder on a 200px screen, with rows that were 30, 100 and 250px below it. */
function createExpandedFolder(height: number, top = 0) {
	vi.stubGlobal("innerHeight", 200);
	document.body.innerHTML = `
		<ul class="file-tree">
			<div class="list collapsible" id="folder" data-top="${top}">
				<ul class="file-tree" id="content" data-top="${top + 30}"></ul>
			</div>
			<li id="staying" data-top="${top + height + 30}"></li>
			<li id="leaving" data-top="${top + height + 100}"></li>
			<li id="offscreen" data-top="${top + height + 250}"></li>
		</ul>`;
	placeRows();
	const $content = document.getElementById("content") as HTMLElement;
	Object.defineProperty($content, "offsetHeight", { value: height });
	return {
		$folder: document.getElementById("folder") as HTMLElement,
		$content,
	};
}

function placeRows() {
	for (const $row of document.querySelectorAll<HTMLElement>("[id]")) {
		$row.getBoundingClientRect = () =>
			new DOMRect(0, +$row.dataset.top!, 9, 30);
	}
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
