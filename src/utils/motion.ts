import { spring } from "motion";
import { animate } from "motion/mini";

/** Where an element comes from or goes to, relative to its place. */
interface Offset {
	x?: number;
	y?: number;
	scale?: number;
}

const GLIDE = { type: spring, visualDuration: 0.2, bounce: 0 };
const ENTER = {
	opacity: { duration: 0.12, ease: "easeOut" as const },
	transform: { type: spring, visualDuration: 0.2, bounce: 0.15 },
};
const EXIT = { duration: 0.12, ease: "easeIn" as const };

const pendingLayouts = new Set<HTMLElement>();

export function canAnimate(element?: HTMLElement | null): boolean {
	return (
		!!element?.isConnected &&
		typeof element.animate === "function" &&
		!document.body.classList.contains("no-animation")
	);
}

/** How far an element is from its place right now, e.g. while it slides in. */
export function getTranslation(element: HTMLElement) {
	const { transform } = getComputedStyle(element);
	if (!transform || transform === "none") return { x: 0, y: 0 };
	const { m41: x, m42: y } = new DOMMatrixReadOnly(transform);
	return { x, y };
}

/**
 * Brings in an element that is already in place and usable. Without an offset
 * it only fades.
 */
export function animateEntrance(element: HTMLElement, offset?: Offset) {
	if (!canAnimate(element)) return;
	const opacity = [0, 1];
	animate(
		element,
		offset
			? { opacity, transform: [toTransform(offset), toTransform()] }
			: { opacity },
		ENTER,
	).then(() => clearStyles(element));
}

/** Continues from wherever an unfinished entrance left the element. */
export async function animateExit(element: HTMLElement, offset?: Offset) {
	if (!canAnimate(element)) return;
	await animate(
		element,
		offset ? { opacity: 0, transform: toTransform(offset) } : { opacity: 0 },
		EXIT,
	);
	clearStyles(element);
}

/** Ends whatever is animating the element, so a gesture can move it. */
export function stopAnimations(element: HTMLElement) {
	for (const animation of element.getAnimations()) animation.cancel();
	clearStyles(element);
}

/**
 * Slides elements that the layout just moved from where they were, given as
 * the distance back. One that is still sliding continues without a jump.
 * `end` stops them short of their place, for ones that leave the screen.
 */
export function slideFrom(
	distances: Map<HTMLElement, { x: number; y: number }>,
	end?: Offset,
) {
	const starts = [...distances]
		.filter(([element]) => canAnimate(element))
		.map(([element, { x, y }]) => {
			const current = getTranslation(element);
			return { element, start: { x: x + current.x, y: y + current.y } };
		});
	for (const { element, start } of starts) {
		animate(
			element,
			{ transform: [toTransform(start), toTransform(end)] },
			GLIDE,
		).then(() => clearStyles(element));
	}
}

/** Uncovers the top `height` pixels in step with `slideFrom` of the same height. */
export function revealDown(element: HTMLElement, height: number) {
	if (!canAnimate(element)) return;
	const hidden = element.offsetHeight;
	animate(
		element,
		{
			clipPath: [
				`inset(0px 0px ${hidden}px 0px)`,
				`inset(0px 0px ${hidden - height}px 0px)`,
			],
		},
		GLIDE,
	).then(() => clearStyles(element));
}

/**
 * Call before adding or removing children. Before the next paint, the ones
 * that stayed slide to their new place and the new ones pop in.
 */
export function animateChildrenLayout($container?: HTMLElement | null) {
	if (!$container || !canAnimate($container)) return;
	if (pendingLayouts.has($container)) return;
	pendingLayouts.add($container);

	const previousRects = captureRects($container);
	requestAnimationFrame(() => {
		pendingLayouts.delete($container);
		if (!previousRects.size || !canAnimate($container)) return;
		playLayoutChange($container, previousRects);
	});
}

function playLayoutChange(
	$container: HTMLElement,
	previousRects: Map<HTMLElement, DOMRect>,
) {
	const bounds = $container.getBoundingClientRect();
	const distances = new Map<HTMLElement, { x: number; y: number }>();
	for (const [$child, rect] of captureRects($container)) {
		const previous = previousRects.get($child);
		if (!previous) {
			animateEntrance($child, { scale: 0.85 });
			continue;
		}
		const x = previous.left - rect.left;
		const y = previous.top - rect.top;
		const hasMoved = Math.abs(x) >= 1 || Math.abs(y) >= 1;
		const isNear = Math.abs(x) < bounds.width && Math.abs(y) < bounds.height;
		const isVisible = overlaps(rect, bounds) || overlaps(previous, bounds);
		if (hasMoved && isNear && isVisible) distances.set($child, { x, y });
	}
	slideFrom(distances);
}

function captureRects($container: HTMLElement) {
	const $children = [...$container.children] as HTMLElement[];
	return new Map(
		$children.map(($child) => [$child, $child.getBoundingClientRect()]),
	);
}

function overlaps(rect: DOMRect, bounds: DOMRect) {
	return (
		rect.right > bounds.left &&
		rect.left < bounds.right &&
		rect.bottom > bounds.top &&
		rect.top < bounds.bottom
	);
}

function toTransform({ x = 0, y = 0, scale = 1 }: Offset = {}) {
	return `translate3d(${x}px, ${y}px, 0px) scale(${scale})`;
}

function clearStyles(element: HTMLElement) {
	element.style.opacity = "";
	element.style.transform = "";
	element.style.clipPath = "";
}
