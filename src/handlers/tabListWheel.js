/**
 * Scrolls a horizontal tab list with a vertical mouse wheel.
 * @param {WheelEvent} e
 */
export default function scrollTabListOnWheel(e) {
	const $list = e.currentTarget;
	if (e.ctrlKey || e.deltaX !== 0 || e.deltaY === 0) return;
	if ($list.scrollWidth <= $list.clientWidth) return;

	e.preventDefault();
	$list.scrollLeft += e.deltaY;
}
