import actionStack from "lib/actionStack";

const EDGE_WIDTH = 24;
const START_DISTANCE = 10;
const CLOSE_FRACTION = 0.35;
const CLOSE_VELOCITY = 0.5;
const SETTLE_DURATION = 250;
const moveOptions = { passive: false };

let swipe = null;

/**
 * iPhones have no back button: a swipe from the left edge takes the top page
 * back, following the finger like a native navigation stack.
 */
export default function installSwipeBack() {
	document.addEventListener("touchstart", onTouchStart, { passive: true });
}

/**
 * @param {TouchEvent} event
 */
function onTouchStart(event) {
	if (event.touches.length !== 1) return;
	// A lone new finger means the last gesture ended, even if its touchend was lost.
	if (swipe) {
		stopListening();
		if (swipe.tracking) reset(swipe.page);
		swipe = null;
	}
	const [touch] = event.touches;
	if (touch.clientX > EDGE_WIDTH) return;
	const page = getTopPage();
	if (!page?.contains(event.target)) return;

	swipe = {
		page,
		startX: touch.clientX,
		startY: touch.clientY,
		lastX: touch.clientX,
		lastTime: event.timeStamp,
		offset: 0,
		velocity: 0,
		tracking: false,
	};
	document.addEventListener("touchmove", onTouchMove, moveOptions);
	document.addEventListener("touchend", onTouchEnd);
	document.addEventListener("touchcancel", onTouchEnd);
}

/**
 * @param {TouchEvent} event
 */
function onTouchMove(event) {
	const [touch] = event.touches;
	const deltaX = touch.clientX - swipe.startX;
	const deltaY = Math.abs(touch.clientY - swipe.startY);

	if (!swipe.tracking) {
		if (deltaY > START_DISTANCE && deltaY > deltaX) {
			stopListening();
			swipe = null;
			return;
		}
		if (deltaX < START_DISTANCE || deltaX < deltaY) return;
		swipe.tracking = true;
		swipe.page.classList.add("swipe-back");
	}

	if (event.cancelable) event.preventDefault();
	const elapsed = event.timeStamp - swipe.lastTime;
	if (elapsed > 0) swipe.velocity = (touch.clientX - swipe.lastX) / elapsed;
	swipe.lastX = touch.clientX;
	swipe.lastTime = event.timeStamp;
	swipe.offset = Math.max(0, deltaX);
	swipe.page.style.transform = `translate3d(${swipe.offset}px, 0, 0)`;
}

/**
 * @param {TouchEvent} event
 */
async function onTouchEnd(event) {
	const finished = swipe;
	swipe = null;
	stopListening();
	if (!finished?.tracking) return;

	const { page, offset, velocity } = finished;
	const width = page.offsetWidth;
	const shouldClose =
		event.type === "touchend" &&
		(offset > width * CLOSE_FRACTION || velocity > CLOSE_VELOCITY);

	if (shouldClose) {
		await slide(page, width);
		const resetOnHide = () => {
			page.off("hide", resetOnHide);
			reset(page);
		};
		page.on("hide", resetOnHide);
		actionStack.pop();
		if (page.hiding) return;
		// The back action stayed inside the page, e.g. a folder up in the file browser.
		page.off("hide", resetOnHide);
	}

	await slide(page, 0);
	reset(page);
}

function getTopPage() {
	const page = [...tag.getAll("wc-page:not(.primary)")].pop();
	return page && !page.hiding ? page : null;
}

/**
 * @param {HTMLElement} page
 * @param {number} offset
 */
async function slide(page, offset) {
	const from = page.style.transform;
	const to = `translate3d(${offset}px, 0, 0)`;
	page.style.transform = to;
	if (document.body.classList.contains("no-animation")) return;
	// Native animation: motion would remember the transform and write it back on
	// the page's next fade-in, keeping a reused page off screen.
	await page.animate([{ transform: from }, { transform: to }], {
		duration: SETTLE_DURATION,
		easing: "ease-out",
	}).finished;
}

/**
 * @param {HTMLElement} page
 */
function reset(page) {
	page.classList.remove("swipe-back");
	page.style.transform = "";
}

function stopListening() {
	document.removeEventListener("touchmove", onTouchMove, moveOptions);
	document.removeEventListener("touchend", onTouchEnd);
	document.removeEventListener("touchcancel", onTouchEnd);
}
