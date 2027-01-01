import actionStack from "lib/actionStack";
import { BANNER_SUPPRESSION_REASON, setBannerSuppressed } from "lib/startAd";
import { getTopPage } from "utils/closePages";
import { stopAnimations } from "utils/motion";

const EDGE_WIDTH = 24;
const START_DISTANCE = 10;
const CLOSE_FRACTION = 0.35;
const CLOSE_VELOCITY = 0.5;
const VELOCITY_TIMEOUT = 100;
const SETTLE_DURATION = 250;
const startOptions = { capture: true, passive: true };
const moveOptions = { capture: true, passive: false };
const endOptions = { capture: true };

interface SwipePage extends HTMLElement {
	readonly hiding: boolean;
	on(event: "hide", callback: () => void): void;
	off(event: "hide", callback: () => void): void;
}

interface Swipe {
	page: SwipePage;
	touchId: number;
	startX: number;
	startY: number;
	lastX: number;
	lastTime: number;
	offset: number;
	velocity: number;
	tracking: boolean;
}

let swipe: Swipe | null = null;
let settlingPage: SwipePage | null = null;

/**
 * iPhones have no back button: a swipe from the left edge takes the top page
 * back, following the finger like a native navigation stack.
 */
export default function installSwipeBack() {
	// Capture, so pages that stop touch events from bubbling still get the gesture.
	window.addEventListener("touchstart", onTouchStart, startOptions);
}

function onTouchStart(event: TouchEvent) {
	if (swipe) {
		// Another finger joined, or the last touchend was lost.
		cancel();
		if (event.touches.length !== 1) return;
	}
	if (event.touches.length !== 1 || settlingPage) return;
	const [touch] = event.touches;
	if (touch.clientX > EDGE_WIDTH) return;
	const page = getTopPage() as SwipePage | undefined;
	if (!page || page.hiding || !page.contains(event.target as Node)) return;

	swipe = {
		page,
		touchId: touch.identifier,
		startX: touch.clientX,
		startY: touch.clientY,
		lastX: touch.clientX,
		lastTime: event.timeStamp,
		offset: 0,
		velocity: 0,
		tracking: false,
	};
	window.addEventListener("touchmove", onTouchMove, moveOptions);
	window.addEventListener("touchend", onTouchEnd, endOptions);
	window.addEventListener("touchcancel", onTouchEnd, endOptions);
}

function onTouchMove(event: TouchEvent) {
	if (!swipe) return;
	const touch = findTouch(event.touches, swipe.touchId);
	if (!touch) return;
	const deltaX = touch.clientX - swipe.startX;
	const deltaY = Math.abs(touch.clientY - swipe.startY);

	if (!swipe.tracking) {
		const isScroll = deltaY > START_DISTANCE && deltaY > deltaX;
		// Taking over a closing page would cancel the exit that removes it.
		if (isScroll || swipe.page.hiding) {
			stopListening();
			swipe = null;
			return;
		}
		if (deltaX < START_DISTANCE || deltaX < deltaY) return;
		swipe.tracking = true;
		stopAnimations(swipe.page);
		swipe.page.classList.add("swipe-back");
		// The native banner would stay put while the page slides away under it.
		setBannerSuppressed(BANNER_SUPPRESSION_REASON.SWIPE_BACK, true);
		cancelChildGesture(event, touch);
	}

	// The page follows the finger now: keep inner scrollers and tab swipes out.
	event.stopPropagation();
	if (event.cancelable) event.preventDefault();
	const elapsed = event.timeStamp - swipe.lastTime;
	if (elapsed > 0) swipe.velocity = (touch.clientX - swipe.lastX) / elapsed;
	swipe.lastX = touch.clientX;
	swipe.lastTime = event.timeStamp;
	swipe.offset = Math.max(0, deltaX);
	swipe.page.style.transform = `translate3d(${swipe.offset}px, 0, 0)`;
}

function onTouchEnd(event: TouchEvent) {
	// Skip the touchcancel sent to the controls under the finger.
	if (!event.isTrusted) return;
	if (!swipe || !findTouch(event.changedTouches, swipe.touchId)) return;
	const finished = swipe;
	swipe = null;
	stopListening();
	if (!finished.tracking) return;
	// The controls under the finger were cancelled: the release is not their tap.
	event.stopPropagation();
	if (event.cancelable) event.preventDefault();

	const { page, offset, lastTime } = finished;
	const width = page.offsetWidth;
	const velocity =
		event.timeStamp - lastTime > VELOCITY_TIMEOUT ? 0 : finished.velocity;
	const shouldClose =
		event.type === "touchend" &&
		getTopPage() === page &&
		!page.hiding &&
		(offset > width * CLOSE_FRACTION || velocity > CLOSE_VELOCITY);

	// Released short, or the back action stayed inside the page, e.g. a folder
	// up in the file browser.
	if (!shouldClose || !goBack(page, width)) settle(page);
}

/**
 * Runs the back action while the swiped page still owns the top of the stack.
 * @returns Whether the page is closing.
 */
function goBack(page: SwipePage, width: number): boolean {
	let animation: Animation | null = null;
	const resetOnHide = () => {
		page.off("hide", resetOnHide);
		animation?.cancel();
		reset(page);
	};
	// Listen first: without animations the page is removed inside pop().
	page.on("hide", resetOnHide);
	actionStack.pop();
	if (!page.hiding) {
		page.off("hide", resetOnHide);
		return false;
	}
	if (page.isConnected) animation = slide(page, width);
	return true;
}

function cancel() {
	if (!swipe) return;
	const { page, tracking } = swipe;
	swipe = null;
	stopListening();
	if (tracking) settle(page);
}

async function settle(page: SwipePage) {
	settlingPage = page;
	try {
		await slide(page, 0)?.finished;
	} catch (error) {
		console.error(error);
	} finally {
		reset(page);
		settlingPage = null;
	}
}

/**
 * Ends the gesture of the controls under the finger, such as a pending long
 * press, as the browser does when native scrolling takes a touch over.
 */
function cancelChildGesture(event: TouchEvent, touch: Touch) {
	event.target?.dispatchEvent(
		new TouchEvent("touchcancel", {
			bubbles: true,
			changedTouches: [touch],
		}),
	);
}

function findTouch(touches: TouchList, id: number) {
	return [...touches].find((touch) => touch.identifier === id);
}

function slide(page: SwipePage, offset: number): Animation | null {
	const from = page.style.transform;
	const to = `translate3d(${offset}px, 0, 0)`;
	page.style.transform = to;
	if (document.body.classList.contains("no-animation")) return null;
	// Native animation: motion would remember the transform and write it back on
	// the page's next fade-in, keeping a reused page off screen.
	return page.animate([{ transform: from }, { transform: to }], {
		duration: SETTLE_DURATION,
		easing: "ease-out",
	});
}

function reset(page: SwipePage) {
	page.classList.remove("swipe-back");
	page.style.transform = "";
	setBannerSuppressed(BANNER_SUPPRESSION_REASON.SWIPE_BACK, false);
}

function stopListening() {
	window.removeEventListener("touchmove", onTouchMove, moveOptions);
	window.removeEventListener("touchend", onTouchEnd, endOptions);
	window.removeEventListener("touchcancel", onTouchEnd, endOptions);
}
